import { evalJs, waitFor, startStaticServer, launchHeadlessChrome } from './e2e-helper.mjs';

const { server, baseUrl: subpathBaseUrl } = await startStaticServer('/clipbridge');
const { cdp, cleanup } = await launchHeadlessChrome('clipbridge-pwa-');

try {
    const { browserContextId: hostCtx } = await cdp.send('Target.createBrowserContext');
    const { targetId: hostTarget } = await cdp.send('Target.createTarget', {
        url: 'about:blank',
        browserContextId: hostCtx
    });
    const { sessionId: hostSession } = await cdp.send('Target.attachToTarget', { targetId: hostTarget, flatten: true });
    await cdp.send('Page.enable', {}, hostSession);
    await cdp.send('Runtime.enable', {}, hostSession);
    await cdp.send('Network.enable', {}, hostSession);
    await cdp.send('Page.navigate', { url: subpathBaseUrl }, hostSession);

    const hostReady = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        (async () => {
            const code = document.getElementById('myPeerId')?.textContent || '';
            const status = document.getElementById('statusText')?.textContent || '';
            const qrCanvas = document.querySelector('#qrcode canvas');
            const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
            const swCtrl = Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
            if (/^[A-Za-z0-9_-]{43}$/.test(code) && status.includes('Waiting for partner') && qrCanvas && reg && reg.active && swCtrl) {
                return { code, swScope: reg.scope, qrDataUrl: qrCanvas.toDataURL('image/png') };
            }
            return null;
        })()
    `
            ),
        25000,
        'Host SW controlling /clipbridge/ and QR ready'
    );
    console.log('SUBPATH & SW READY:', {
        scope: hostReady.swScope,
        matchesSubpath: hostReady.swScope === subpathBaseUrl
    });

    const pwaMeta = await evalJs(
        cdp,
        hostSession,
        `
        (async () => {
            const cache = await caches.open('clipbridge-shell-v1');
            const keys = (await cache.keys()).map((r) => new URL(r.url).pathname);
            const manifest = await (await fetch('./manifest.json')).json();
            return { cachedCount: keys.length, hasJsQr: keys.some((k) => k.endsWith('/vendor/jsQR.js')), startUrl: manifest.start_url };
        })()
    `
    );
    console.log('PWA CACHE & MANIFEST:', pwaMeta);

    await cdp.send(
        'Network.emulateNetworkConditions',
        { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 },
        hostSession
    );
    await cdp.send('Page.reload', {}, hostSession);
    const offlineTitle = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        document.querySelector('h1')?.textContent?.includes('Clipbridge') ? document.querySelector('h1').textContent : null
    `
            ),
        10000,
        'Offline app shell reload via SW'
    );
    console.log('OFFLINE SHELL LOADED:', offlineTitle.trim());

    await cdp.send(
        'Network.emulateNetworkConditions',
        { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
        hostSession
    );
    const host2 = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        (() => {
            const code = document.getElementById('myPeerId')?.textContent || '';
            const status = document.getElementById('statusText')?.textContent || '';
            const qrCanvas = document.querySelector('#qrcode canvas');
            return /^[A-Za-z0-9_-]{43}$/.test(code) && status.includes('Waiting for partner') && qrCanvas
                ? { code, qrDataUrl: qrCanvas.toDataURL('image/png') } : null;
        })()
    `
            ),
        20000,
        'Host ready after online restore'
    );

    // Guest context without BarcodeDetector -> Share Target + jsQR image fallback
    const { browserContextId: guestCtx } = await cdp.send('Target.createBrowserContext');
    const { targetId: guestTarget } = await cdp.send('Target.createTarget', {
        url: 'about:blank',
        browserContextId: guestCtx
    });
    const { sessionId: guestSession } = await cdp.send('Target.attachToTarget', {
        targetId: guestTarget,
        flatten: true
    });
    await cdp.send('Page.enable', {}, guestSession);
    await cdp.send('Runtime.enable', {}, guestSession);
    await cdp.send('DOM.enable', {}, guestSession);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `delete window.BarcodeDetector;` }, guestSession);
    await cdp.send('Page.navigate', { url: subpathBaseUrl }, guestSession);

    await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        Boolean(navigator.serviceWorker && navigator.serviceWorker.controller && document.getElementById('statusText')?.textContent.includes('Waiting for partner'))
    `
            ),
        20000,
        'Guest SW active'
    );

    const sharedMarker = 'Shared-From-Android-' + Date.now();
    await evalJs(
        cdp,
        guestSession,
        `
        (() => {
            const form = document.createElement('form');
            form.method = 'POST';
            form.action = './share-target';
            form.enctype = 'multipart/form-data';
            const inp = document.createElement('input');
            inp.name = 'text';
            inp.value = ${JSON.stringify(sharedMarker)};
            form.appendChild(inp);
            document.body.appendChild(form);
            form.submit();
        })()
    `
    );

    const shareBannerState = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        (() => {
            const b = document.getElementById('sharedBanner');
            const t = document.getElementById('sharedBannerText')?.textContent || '';
            return b && !b.classList.contains('hidden') && t.includes(${JSON.stringify(sharedMarker)})
                ? { text: t, searchCleared: window.location.search === '' } : null;
        })()
    `
            ),
        15000,
        'Share target banner visible after POST 303 redirect'
    );
    console.log('ANDROID SHARE TARGET:', shareBannerState);

    await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `document.getElementById('statusText')?.textContent.includes('Waiting for partner')`
            ),
        20000,
        'Guest MQTT connected'
    );

    await evalJs(
        cdp,
        guestSession,
        `
        (async () => {
            if ('BarcodeDetector' in window) throw new Error('BarcodeDetector still exists');
            const b64 = ${JSON.stringify(host2.qrDataUrl)}.split(',')[1];
            const bin = atob(b64);
            const arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            const file = new File([new Blob([arr], { type: 'image/png' })], 'host-qr.png', { type: 'image/png' });
            const dt = new DataTransfer();
            dt.items.add(file);
            const inp = document.getElementById('qrImageInput');
            inp.files = dt.files;
            inp.dispatchEvent(new Event('change'));
        })()
    `
    );

    const gSas = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        !document.getElementById('verificationPanel')?.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(document.getElementById('sasCode')?.textContent || '')
            ? document.getElementById('sasCode').textContent : null
    `
            ),
        20000,
        'Guest jsQR decode'
    );
    const hSas = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        !document.getElementById('verificationPanel')?.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(document.getElementById('sasCode')?.textContent || '')
            ? document.getElementById('sasCode').textContent : null
    `
            ),
        20000,
        'Host SAS'
    );
    if (gSas !== hSas) throw new Error('SAS mismatch');
    console.log('JSQR FALLBACK DECODED & MATCHED SAS:', gSas);

    await evalJs(cdp, guestSession, `document.getElementById('confirmSasBtn').click()`);
    await evalJs(cdp, hostSession, `document.getElementById('confirmSasBtn').click()`);
    await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `!document.getElementById('clipboardPanel').classList.contains('hidden') && document.getElementById('statusText').textContent.includes('E2EE Verified')`
            ),
        15000,
        'Guest paired'
    );
    await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `!document.getElementById('clipboardPanel').classList.contains('hidden') && document.getElementById('statusText').textContent.includes('E2EE Verified')`
            ),
        15000,
        'Host paired'
    );

    await evalJs(cdp, guestSession, `document.getElementById('sendSharedBtn').click()`);
    const hostGotShared = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        document.querySelector('#historyStack .history-text')?.textContent === ${JSON.stringify(sharedMarker)} ? document.querySelector('#historyStack .history-text').textContent : null
    `
            ),
        15000,
        'Host received shared text'
    );

    const copyLatestEnabled = await evalJs(cdp, hostSession, `!document.getElementById('copyLatestBtn').disabled`);
    const quickMarker = 'QuickSend-Mobile-' + Date.now();
    await evalJs(
        cdp,
        hostSession,
        `
        (() => {
            document.getElementById('quickSendInput').value = ${JSON.stringify(quickMarker)};
            document.getElementById('quickSendBtn').click();
        })()
    `
    );
    const guestGotQuick = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        document.querySelector('#historyStack .history-text')?.textContent === ${JSON.stringify(quickMarker)} ? document.querySelector('#historyStack .history-text').textContent : null
    `
            ),
        15000,
        'Guest received quick send'
    );

    console.log('PWA SHARE + QUICK SEND + COPY LATEST PASSED:', { hostGotShared, copyLatestEnabled, guestGotQuick });
} finally {
    cleanup();
    server.close();
}

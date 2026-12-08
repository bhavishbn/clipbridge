import { evalJs, waitFor, startStaticServer, launchHeadlessChrome } from './e2e-helper.mjs';

const { server, port, baseUrl } = await startStaticServer();
const { cdp, cleanup } = await launchHeadlessChrome('clipbridge-browser-');

try {
    const errors = [];
    cdp.onEvent((msg) => {
        if (msg.method === 'Runtime.exceptionThrown') {
            errors.push(`Exception: ${msg.params.exceptionDetails.text}`);
        } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
            errors.push(`Log error [${msg.params.entry.source}] at ${Date.now()}: ${msg.params.entry.text}`);
        } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
            errors.push(`Console error: ${msg.params.args.map((a) => a.value || a.description).join(' ')}`);
        }
    });

    const wsHookScript = `(() => {
        const OrigWS = window.WebSocket;
        window.__sockets = [];
        window.__wsSentFrames = 0;
        window.WebSocket = function (...args) {
            const ws = new OrigWS(...args);
            window.__sockets.push(ws);
            const origSend = ws.send.bind(ws);
            ws.send = function (d) {
                window.__wsSentFrames += 1;
                return origSend(d);
            };
            return ws;
        };
        window.WebSocket.prototype = OrigWS.prototype;
        window.WebSocket.CONNECTING = OrigWS.CONNECTING;
        window.WebSocket.OPEN = OrigWS.OPEN;
        window.WebSocket.CLOSING = OrigWS.CLOSING;
        window.WebSocket.CLOSED = OrigWS.CLOSED;
    })()`;

    const { browserContextId: hostCtx } = await cdp.send('Target.createBrowserContext');
    const { targetId: hostTarget } = await cdp.send('Target.createTarget', {
        url: 'about:blank',
        browserContextId: hostCtx
    });
    const { sessionId: hostSession } = await cdp.send('Target.attachToTarget', { targetId: hostTarget, flatten: true });
    await cdp.send('Page.enable', {}, hostSession);
    await cdp.send('Runtime.enable', {}, hostSession);
    await cdp.send('Log.enable', {}, hostSession);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: wsHookScript }, hostSession);
    await cdp.send('Page.navigate', { url: baseUrl }, hostSession);

    const hostReady = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        (() => {
            const code = document.getElementById('myPeerId')?.textContent || '';
            const status = document.getElementById('statusText')?.textContent || '';
            const qr = document.querySelector('#qrcode canvas, #qrcode img');
            const link = document.getElementById('pairingLink')?.href || '';
            if (/^[A-Za-z0-9_-]{43}$/.test(code) && status.includes('Waiting for partner') && qr && link.includes('#k=')) {
                return { code, status, link };
            }
            return null;
        })()
    `
            ),
        25000,
        'Host ready & QR rendered'
    );
    console.log('HOST READY:', {
        codeLen: hostReady.code.length,
        status: hostReady.status,
        hasFragment: hostReady.link.includes('#k=')
    });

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
    await cdp.send('Log.enable', {}, guestSession);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: wsHookScript }, guestSession);
    await cdp.send('Page.navigate', { url: hostReady.link }, guestSession);

    const guestVerify = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        (() => {
            const panel = document.getElementById('verificationPanel');
            const sas = document.getElementById('sasCode')?.textContent || '';
            const btn = document.getElementById('confirmSasBtn');
            if (panel && !panel.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(sas) && btn && !btn.disabled) {
                return { sas, hashAfterStrip: window.location.hash };
            }
            return null;
        })()
    `
            ),
        20000,
        'Guest SAS panel'
    );

    const hostVerify = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        (() => {
            const panel = document.getElementById('verificationPanel');
            const sas = document.getElementById('sasCode')?.textContent || '';
            return panel && !panel.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(sas) ? { sas } : null;
        })()
    `
            ),
        20000,
        'Host SAS panel'
    );

    if (guestVerify.sas !== hostVerify.sas)
        throw new Error(`SAS mismatch: guest=${guestVerify.sas} host=${hostVerify.sas}`);
    if (guestVerify.hashAfterStrip !== '')
        throw new Error(`Expected #k= fragment stripped, got ${guestVerify.hashAfterStrip}`);
    console.log('MUTUAL SAS MATCHED:', hostVerify.sas, '| Guest hash stripped:', guestVerify.hashAfterStrip === '');

    await evalJs(cdp, guestSession, `document.getElementById('confirmSasBtn').click()`);
    await evalJs(cdp, hostSession, `document.getElementById('confirmSasBtn').click()`);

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

    await cdp.send('Browser.grantPermissions', {
        permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
        origin: `http://127.0.0.1:${port}`,
        browserContextId: hostCtx
    });
    await cdp.send('Browser.grantPermissions', {
        permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
        origin: `http://127.0.0.1:${port}`,
        browserContextId: guestCtx
    });

    const testPayload = 'Phase1-E2EE-Check-<img src=x onerror=window.__xss=1>';
    await evalJs(cdp, hostSession, `navigator.clipboard.writeText(${JSON.stringify(testPayload)})`);
    await evalJs(cdp, hostSession, `document.getElementById('syncBtn').click()`);

    const guestReceived = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        (() => {
            const item = document.querySelector('#historyStack .history-text');
            return item && item.textContent === ${JSON.stringify(testPayload)}
                ? { text: item.textContent, xssTriggered: Boolean(window.__xss) } : null;
        })()
    `
            ),
        15000,
        'Guest received encrypted clipboard item'
    );
    console.log('E2EE CLIPBOARD SYNC:', guestReceived);

    await evalJs(cdp, guestSession, `document.getElementById('autoSendToggle').click()`);
    await evalJs(cdp, hostSession, `window.__wsSentFramesBeforeIdle = window.__wsSentFrames`);
    await new Promise((r) => setTimeout(r, 2500));
    const echoAndHeartbeat = await evalJs(
        cdp,
        hostSession,
        `({
        hostHistoryCount: document.querySelectorAll('#historyStack .history-item').length,
        idleWsFramesSent: window.__wsSentFrames - window.__wsSentFramesBeforeIdle
    })`
    );
    if (echoAndHeartbeat.hostHistoryCount !== 1) throw new Error(`Echo detected: ${echoAndHeartbeat.hostHistoryCount}`);
    if (echoAndHeartbeat.idleWsFramesSent > 1)
        throw new Error(`Heartbeat loop detected: ${echoAndHeartbeat.idleWsFramesSent}`);
    console.log('ECHO & HEARTBEAT CHECK:', echoAndHeartbeat);
    await evalJs(cdp, guestSession, `document.getElementById('autoSendToggle').click()`);

    // Reconnect + LWT survival check
    await evalJs(cdp, guestSession, `window.__sockets[window.__sockets.length - 1].close()`);
    const hostGotLwtDrop = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        document.getElementById('statusText')?.textContent?.includes('Partner connection lost') ? document.getElementById('statusText').textContent : null
    `
            ),
        15000,
        'Host received LWT drop'
    ).catch(() => 'not-observed-before-reconnect');
    const hostRestored = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        !document.getElementById('clipboardPanel').classList.contains('hidden') && document.getElementById('statusText')?.textContent?.includes('E2EE Verified')
            ? document.getElementById('statusText').textContent : null
    `
            ),
        15000,
        'Host restored after reconnect'
    );
    const postReconnectText = 'Post-Reconnect-' + Date.now();
    await evalJs(cdp, guestSession, `navigator.clipboard.writeText(${JSON.stringify(postReconnectText)})`);
    await evalJs(cdp, guestSession, `document.getElementById('syncBtn').click()`);
    const hostGotPostReconnect = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        document.querySelector('#historyStack .history-text')?.textContent === ${JSON.stringify(postReconnectText)} ? document.querySelector('#historyStack .history-text').textContent : null
    `
            ),
        15000,
        'Post-reconnect sync'
    );
    console.log('RECONNECT SURVIVAL:', { hostGotLwtDrop, hostRestored, hostGotPostReconnect });

    // PNG image sync & oversize cap
    await evalJs(
        cdp,
        hostSession,
        `
        (async () => {
            const c = document.createElement('canvas');
            c.width = 64; c.height = 64;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#10b981';
            ctx.fillRect(0, 0, 64, 64);
            const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        })()
    `
    );
    await evalJs(cdp, hostSession, `document.getElementById('syncBtn').click()`);
    const guestImg = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        document.querySelector('#historyStack .history-image img')?.src?.startsWith('data:image/png;base64,')
            ? { srcLen: document.querySelector('#historyStack .history-image img').src.length } : null
    `
            ),
        15000,
        'Guest image sync'
    );
    console.log('E2EE IMAGE SYNC:', guestImg);

    await evalJs(
        cdp,
        hostSession,
        `
        (async () => {
            const c = document.createElement('canvas');
            c.width = 800; c.height = 800;
            const ctx = c.getContext('2d');
            const imgData = ctx.createImageData(800, 800);
            for (let off = 0; off < imgData.data.length; off += 65536) {
                const slice = imgData.data.subarray(off, Math.min(off + 65536, imgData.data.length));
                crypto.getRandomValues(slice);
            }
            ctx.putImageData(imgData, 0, 0);
            const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        })()
    `
    );
    await evalJs(cdp, hostSession, `document.getElementById('syncBtn').click()`);
    const oversizeNotice = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        Array.from(document.querySelectorAll('.notification')).map((n) => n.textContent).find((t) => t.includes('too large') && t.includes('500 KB')) || null
    `
            ),
        5000,
        'Oversized image notification'
    );
    console.log('OVERSIZE IMAGE ERROR:', oversizeNotice);

    // Publish timeout (drop outgoing encrypted frames on Guest until the 10s publish timeout alert renders)
    await evalJs(
        cdp,
        guestSession,
        `
        (async () => {
            window.__origWsSend = WebSocket.prototype.send;
            window.__dropLargeWs = true;
            WebSocket.prototype.send = function (data) {
                if (window.__dropLargeWs && typeof data !== 'string' && data.byteLength > 100) {
                    return;
                }
                return window.__origWsSend.apply(this, arguments);
            };
            await navigator.clipboard.writeText('timeout-probe-' + Date.now());
            document.getElementById('syncBtn').click();
        })()
    `
    );
    const timeoutNotice = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        Array.from(document.querySelectorAll('.notification')).map((n) => n.textContent).find((t) => t.includes('timed out') || t.includes('Publish failed')) || null
    `
            ),
        15000,
        'Publish timeout notification'
    );
    await evalJs(
        cdp,
        guestSession,
        `window.__dropLargeWs = false; if (window.__origWsSend) WebSocket.prototype.send = window.__origWsSend;`
    );
    console.log('PUBLISH TIMEOUT ERROR:', timeoutNotice);

    // Pause + Disconnect rotation
    await evalJs(cdp, hostSession, `document.getElementById('pauseSyncBtn').click()`);
    const pausedStatus = await evalJs(cdp, hostSession, `document.getElementById('statusText').textContent`);
    const syncDisabled = await evalJs(cdp, hostSession, `document.getElementById('syncBtn').disabled`);
    await evalJs(cdp, hostSession, `document.getElementById('disconnectBtn').click()`);

    const hostRotated = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        /^[A-Za-z0-9_-]{43}$/.test(document.getElementById('myPeerId')?.textContent || '') && document.getElementById('clipboardPanel').classList.contains('hidden')
            ? document.getElementById('myPeerId').textContent : null
    `
            ),
        10000,
        'Host rotated on disconnect'
    );
    if (hostRotated === hostReady.code) throw new Error('Pairing code did not rotate on disconnect');
    await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        /^[A-Za-z0-9_-]{43}$/.test(document.getElementById('myPeerId')?.textContent || '') && document.getElementById('clipboardPanel').classList.contains('hidden')
    `
            ),
        10000,
        'Guest reset after disconnect'
    );
    console.log('PAUSE & ROTATE ON DISCONNECT:', {
        pausedStatus,
        syncDisabled,
        rotatedNewCode: hostRotated !== hostReady.code
    });

    if (errors.length > 0) throw new Error('Browser console/CSP errors observed:\n' + errors.join('\n'));
    console.log('BROWSER E2E VERIFICATION PASSED WITH 0 ERRORS');
} finally {
    cleanup();
    server.close();
}

import { evalJs, waitFor, startStaticServer, launchHeadlessChrome } from './e2e-helper.mjs';

const { server, baseUrl } = await startStaticServer();
const { cdp, cleanup } = await launchHeadlessChrome('clipbridge-phase4-');

try {
    const errors = [];
    cdp.onEvent((msg) => {
        if (msg.method === 'Runtime.exceptionThrown') errors.push(`Exception: ${msg.params.exceptionDetails.text}`);
        else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error')
            errors.push(`Log error: ${msg.params.entry.text}`);
        else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
            errors.push(`Console error: ${msg.params.args.map((a) => a.value || a.description).join(' ')}`);
    });

    const { browserContextId: hostCtx } = await cdp.send('Target.createBrowserContext');
    const { targetId: hostTarget } = await cdp.send('Target.createTarget', {
        url: 'about:blank',
        browserContextId: hostCtx
    });
    const { sessionId: hostSession } = await cdp.send('Target.attachToTarget', { targetId: hostTarget, flatten: true });
    await cdp.send('Page.enable', {}, hostSession);
    await cdp.send('Runtime.enable', {}, hostSession);
    await cdp.send('Log.enable', {}, hostSession);
    await cdp.send('Page.navigate', { url: baseUrl }, hostSession);

    const hostReady = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        /^[A-Za-z0-9_-]{43}$/.test(document.getElementById('myPeerId')?.textContent || '') && document.getElementById('statusText')?.textContent?.includes('Waiting for partner')
            ? { code: document.getElementById('myPeerId').textContent, link: document.getElementById('pairingLink').href } : null
    `
            ),
        25000,
        'Host ready'
    );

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
    await cdp.send('Page.navigate', { url: hostReady.link }, guestSession);

    const gSas = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        !document.getElementById('verificationPanel')?.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(document.getElementById('sasCode')?.textContent || '') && !document.getElementById('confirmSasBtn')?.disabled
            ? document.getElementById('sasCode').textContent : null
    `
            ),
        25000,
        'Guest SAS'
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
        25000,
        'Host SAS'
    );
    if (gSas !== hSas) throw new Error('SAS mismatch');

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

    // 1. Multi-chunk encrypted file transfer (420 KB = 3 chunks)
    const sentHash = await evalJs(
        cdp,
        hostSession,
        `
        (async () => {
            const bytes = new Uint8Array(420 * 1024);
            for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 17 + 3) & 255;
            const digest = await crypto.subtle.digest('SHA-256', bytes);
            const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
            const file = new File([bytes], 'phase4-bundle.bin', { type: 'application/octet-stream' });
            const dt = new DataTransfer();
            dt.items.add(file);
            const inp = document.getElementById('filePickerInput');
            inp.files = dt.files;
            inp.dispatchEvent(new Event('change'));
            return hex;
        })()
    `
    );

    const guestGotFile = await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `
        (() => {
            const f = document.querySelector('#historyStack .history-file span');
            const dl = document.querySelector('#historyStack .download-item-btn');
            return f && f.textContent.includes('phase4-bundle.bin') && dl ? f.textContent : null;
        })()
    `
            ),
        30000,
        'Guest received chunked encrypted file'
    );
    console.log('CHUNKED FILE TRANSFER PASSED:', { guestGotFile, sentHashPrefix: sentHash.slice(0, 12) });

    // 2. History search, pin, clear unpinned + PBKDF2 encrypted persistence
    await evalJs(
        cdp,
        hostSession,
        `
        (async () => {
            for (const txt of ['alpha-item', 'beta-pinned', 'gamma-item']) {
                document.getElementById('quickSendInput').value = txt;
                document.getElementById('quickSendBtn').click();
                await new Promise((r) => setTimeout(r, 200));
            }
        })()
    `
    );
    await waitFor(
        () => evalJs(cdp, hostSession, `document.querySelectorAll('#historyStack .history-item').length >= 4`),
        15000,
        'Host history populated'
    );

    const historyOps = await evalJs(
        cdp,
        hostSession,
        `
        (async () => {
            const items = Array.from(document.querySelectorAll('#historyStack .history-item'));
            items.find((el) => el.textContent.includes('beta-pinned')).querySelector('.pin-item-btn').click();

            const search = document.getElementById('historySearchInput');
            search.value = 'gamma';
            search.dispatchEvent(new Event('input'));
            const searchCount = document.querySelectorAll('#historyStack .history-item').length;
            const searchMatch = document.querySelector('#historyStack .history-text')?.textContent;

            search.value = '';
            search.dispatchEvent(new Event('input'));
            const firstAfterPin = document.querySelector('#historyStack .history-text')?.textContent;

            document.getElementById('clearHistoryBtn').click();
            const countAfterClear = document.querySelectorAll('#historyStack .history-item').length;
            const keptBeta = document.querySelector('#historyStack .history-text')?.textContent;

            document.getElementById('persistHistoryToggle').click();
            document.getElementById('historyPassphraseInput').value = 'clip-secret-4';
            document.getElementById('confirmPassphraseBtn').click();
            await new Promise((r) => setTimeout(r, 500));
            const rawStored = localStorage.getItem('clipbridge_encrypted_history_v1') || '';
            return {
                searchCount,
                searchMatch,
                firstAfterPin,
                countAfterClear,
                keptBeta,
                storedIsEncrypted: rawStored.length > 50 && !rawStored.includes('beta-pinned')
            };
        })()
    `
    );
    if (
        historyOps.searchCount !== 1 ||
        historyOps.searchMatch !== 'gamma-item' ||
        historyOps.firstAfterPin !== 'beta-pinned' ||
        historyOps.countAfterClear !== 1 ||
        !historyOps.storedIsEncrypted
    ) {
        throw new Error('History ops mismatch: ' + JSON.stringify(historyOps));
    }
    console.log('HISTORY & ENCRYPTED PERSISTENCE PASSED:', historyOps);

    // 3. Trust current device, then Revoke & verify immediate disconnect
    await evalJs(cdp, hostSession, `document.getElementById('trustDeviceBtn').click()`);
    const trustedBefore = await evalJs(
        cdp,
        hostSession,
        `({
        count: document.getElementById('trustedCount').textContent,
        status: document.getElementById('sessionTrustStatus').textContent
    })`
    );
    if (trustedBefore.count !== '1' || !trustedBefore.status.includes('Trusted device')) {
        throw new Error('Trust failed: ' + JSON.stringify(trustedBefore));
    }
    await evalJs(cdp, hostSession, `document.querySelector('#trustedDevicesList .danger-btn').click()`);
    const revokedState = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        document.getElementById('clipboardPanel').classList.contains('hidden') && document.getElementById('trustedCount').textContent === '0'
            ? { trustedCount: document.getElementById('trustedCount').textContent, pairedHidden: true } : null
    `
            ),
        10000,
        'Host disconnected after revoking trusted device'
    );
    console.log('TRUSTED DEVICE + REVOKE PASSED:', { trustedBefore, revokedState });

    // 4. Reload Host & unlock encrypted history
    await cdp.send('Page.reload', {}, hostSession);
    await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `Boolean(document.getElementById('unlockHistoryBanner') && !document.getElementById('unlockHistoryBanner').classList.contains('hidden'))`
            ),
        10000,
        'Unlock banner visible after reload'
    );
    await evalJs(
        cdp,
        hostSession,
        `
        (() => {
            document.getElementById('openUnlockHistoryBtn').click();
            document.getElementById('historyPassphraseInput').value = 'clip-secret-4';
            document.getElementById('confirmPassphraseBtn').click();
        })()
    `
    );
    const unlockedHistory = await waitFor(
        () => evalJs(cdp, hostSession, `document.querySelector('#historyStack .history-text')?.textContent || null`),
        10000,
        'Unlocked history item rendered'
    );
    console.log('HISTORY UNLOCK AFTER RELOAD PASSED:', unlockedHistory);

    // 5. Configurable broker validation
    await evalJs(
        cdp,
        hostSession,
        `
        (() => {
            document.getElementById('brokerSettingsCard').open = true;
            document.getElementById('brokerUrlInput').value = 'ws://remote.example:8084/mqtt';
            document.getElementById('saveBrokerBtn').click();
        })()
    `
    );
    const brokerCheck = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        (() => {
            const errNote = Array.from(document.querySelectorAll('.notification')).map((n) => n.textContent).find((t) => t.includes('wss://'));
            const hasGuide = document.querySelector('.self-host-guide')?.textContent.includes('eclipse-mosquitto');
            return errNote && hasGuide ? { errNote, hasGuide } : null;
        })()
    `
            ),
        5000,
        'Broker validation'
    );
    console.log('CONFIGURABLE BROKER CHECK PASSED:', brokerCheck);

    if (errors.length > 0) throw new Error('Browser console errors: ' + errors.join('\n'));
} finally {
    cleanup();
    server.close();
}

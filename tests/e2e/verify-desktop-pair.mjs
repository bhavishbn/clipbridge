import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CdpClient, evalJs, waitFor, startStaticServer, launchHeadlessChrome, ROOT_DIR } from './e2e-helper.mjs';

if (process.platform !== 'win32') {
    console.log('SKIPPING verify-desktop-pair.mjs: packaged Clipbridge.exe + Set-Clipboard test targets Windows.');
    process.exit(0);
}

const electronDir = path.join(ROOT_DIR, 'electron');
const packagedExe = path.join(electronDir, 'dist', 'win-unpacked', 'Clipbridge.exe');
if (!fs.existsSync(packagedExe)) {
    throw new Error(`Packaged executable not found at ${packagedExe}. Run npm run build:win inside electron/ first.`);
}

const { server, baseUrl } = await startStaticServer();
const { chrome, cdp: cCdp, cleanup } = await launchHeadlessChrome('clipbridge-desktop-pair-');

const cleanEnv = { ...process.env };
delete cleanEnv.ELECTRON_RUN_AS_NODE;
const electronProc = spawn(packagedExe, ['--remote-debugging-port=9237'], {
    cwd: electronDir,
    env: cleanEnv,
    stdio: ['ignore', 'pipe', 'pipe']
});

let prevClipboard = '';
try {
    prevClipboard = execSync('powershell -NoProfile -Command "Get-Clipboard -Raw"', { encoding: 'utf8' });
} catch (_e) {}

try {
    const eTarget = await waitFor(
        async () => {
            try {
                const r = await fetch('http://127.0.0.1:9237/json/list');
                if (!r.ok) return null;
                const list = await r.json();
                return list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || null;
            } catch (_e) {
                return null;
            }
        },
        20000,
        'Packaged Electron CDP'
    );
    const eCdp = new CdpClient(eTarget.webSocketDebuggerUrl);
    await eCdp.ready;
    await eCdp.send('Runtime.enable');

    const eReady = await waitFor(
        () =>
            evalJs(
                eCdp,
                undefined,
                `
        /^[A-Za-z0-9_-]{43}$/.test(document.getElementById('myPeerId')?.textContent || '') && document.getElementById('statusText')?.textContent?.includes('Waiting for partner')
            ? { code: document.getElementById('myPeerId').textContent, link: document.getElementById('pairingLink').href } : null
    `
            ),
        20000,
        'Electron Host ready'
    );
    if (!eReady.link.startsWith('https://bhavishbn.github.io/clipbridge/#k=')) {
        throw new Error('Expected hosted web URL in Electron pairing link, got ' + eReady.link);
    }

    const { targetId } = await cCdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId: cSess } = await cCdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cCdp.send('Page.enable', {}, cSess);
    await cCdp.send('Runtime.enable', {}, cSess);
    await cCdp.send('Page.navigate', { url: `${baseUrl}#k=${eReady.code}` }, cSess);

    const cSas = await waitFor(
        () =>
            evalJs(
                cCdp,
                cSess,
                `
        !document.getElementById('verificationPanel')?.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(document.getElementById('sasCode')?.textContent || '') && !document.getElementById('confirmSasBtn')?.disabled
            ? document.getElementById('sasCode').textContent : null
    `
            ),
        20000,
        'Chrome Guest SAS'
    );

    const eSas = await waitFor(
        () =>
            evalJs(
                eCdp,
                undefined,
                `
        !document.getElementById('verificationPanel')?.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(document.getElementById('sasCode')?.textContent || '')
            ? document.getElementById('sasCode').textContent : null
    `
            ),
        20000,
        'Electron Host SAS'
    );

    if (eSas !== cSas) throw new Error(`SAS mismatch: Electron=${eSas} Chrome=${cSas}`);
    await evalJs(cCdp, cSess, `document.getElementById('confirmSasBtn').click()`);
    await evalJs(eCdp, undefined, `document.getElementById('confirmSasBtn').click()`);

    await waitFor(
        () =>
            evalJs(
                eCdp,
                undefined,
                `!document.getElementById('clipboardPanel').classList.contains('hidden') && document.getElementById('statusText').textContent.includes('E2EE Verified')`
            ),
        15000,
        'Electron paired'
    );
    await waitFor(
        () =>
            evalJs(
                cCdp,
                cSess,
                `!document.getElementById('clipboardPanel').classList.contains('hidden') && document.getElementById('statusText').textContent.includes('E2EE Verified')`
            ),
        15000,
        'Chrome paired'
    );

    const eFocused = await evalJs(
        eCdp,
        undefined,
        `
        (() => {
            const cb = document.getElementById('autoSendToggle');
            cb.click();
            return { autoSend: cb.checked };
        })()
    `
    );
    const clipMarker = 'Electron-Focused-AutoSync-' + Date.now();
    execSync(`powershell -NoProfile -Command "Set-Clipboard -Value '${clipMarker}'"`);

    const chromeGotElectronSync = await waitFor(
        () =>
            evalJs(
                cCdp,
                cSess,
                `
        document.querySelector('#historyStack .history-text')?.textContent === ${JSON.stringify(clipMarker)} ? document.querySelector('#historyStack .history-text').textContent : null
    `
            ),
        15000,
        'Chrome received Electron focused clipboard-changed sync'
    );

    console.log('PACKAGED ELECTRON <-> CHROME PAIR PASSED:', {
        sas: eSas,
        hostedQrPrefix: eReady.link.split('#')[0],
        electronAutoSend: eFocused.autoSend,
        syncedFromElectronToChrome: chromeGotElectronSync
    });
    eCdp.close();
} finally {
    try {
        if (prevClipboard) {
            execSync('powershell -NoProfile -Command "Set-Clipboard -Value ([Console]::In.ReadToEnd())"', {
                input: prevClipboard
            });
        }
    } catch (_e) {}
    try {
        execSync(`taskkill /PID ${electronProc.pid} /T /F`, { stdio: 'ignore' });
    } catch (_e) {}
    cleanup();
    void chrome;
    server.close();
}

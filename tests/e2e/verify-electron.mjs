import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CdpClient, ROOT_DIR } from './e2e-helper.mjs';

async function waitForTarget(port, timeoutMs = 25000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const res = await fetch(`http://127.0.0.1:${port}/json/list`);
            if (res.ok) {
                const targets = await res.json();
                const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
                if (page) return page;
            }
        } catch (_e) {}
        await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('Timed out waiting for Electron CDP target');
}

async function verifyLaunch(label, cmd, args, cwd, debugPort) {
    const cleanEnv = { ...process.env };
    delete cleanEnv.ELECTRON_RUN_AS_NODE;
    const proc = spawn(cmd, args, {
        cwd,
        env: cleanEnv,
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let out = '';
    proc.stdout.on('data', (d) => {
        out += d.toString();
    });
    proc.stderr.on('data', (d) => {
        out += d.toString();
    });

    try {
        const target = await waitForTarget(debugPort);
        const cdp = new CdpClient(target.webSocketDebuggerUrl);
        await cdp.ready;

        const errors = [];
        cdp.onEvent((msg) => {
            if (msg.method === 'Runtime.exceptionThrown') {
                const ex = msg.params.exceptionDetails;
                errors.push(
                    `Exception: ${ex.text} (${ex.url}:${ex.lineNumber}:${ex.columnNumber}) ${ex.exception?.description || ''}`
                );
            } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
                errors.push(`Log error [${msg.params.entry.source}]: ${msg.params.entry.text}`);
            } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
                errors.push(`Console error: ${msg.params.args.map((a) => a.value || a.description).join(' ')}`);
            }
        });

        await cdp.send('Runtime.enable');
        await cdp.send('Log.enable');

        let state = null;
        const start = Date.now();
        while (Date.now() - start < 20000) {
            const res = await cdp.send('Runtime.evaluate', {
                expression: `(async () => {
                    const code = document.getElementById('myPeerId')?.textContent || '';
                    const status = document.getElementById('statusText')?.textContent || '';
                    const link = document.getElementById('pairingLink')?.href || '';
                    const qr = Boolean(document.querySelector('#qrcode canvas, #qrcode img'));
                    const settingsCardVisible = !document.getElementById('desktopSettingsCard')?.classList.contains('hidden');
                    const settings = window.clipbridgeDesktop?.getDesktopSettings ? await window.clipbridgeDesktop.getDesktopSettings() : null;
                    if (/^[A-Za-z0-9_-]{43}$/.test(code) && status.includes('Waiting for partner') && qr && settings) {
                        return {
                            codeLen: code.length,
                            status,
                            qrRendered: qr,
                            pairingLinkPrefix: link.split('#')[0],
                            usesHostedWebUrl: link.startsWith('https://bhavishbn.github.io/clipbridge/#k='),
                            noNodeRequire: typeof window.require === 'undefined',
                            noProcessGlobal: typeof window.process === 'undefined',
                            hasDesktopBridge: Boolean(window.clipbridgeDesktop && window.clipbridgeDesktop.isDesktop === true),
                            hasClipboardHook: typeof window.clipbridgeDesktop?.onClipboardChanged === 'function',
                            hasDesktopAction: typeof window.clipbridgeDesktop?.onDesktopAction === 'function',
                            settingsCardVisible,
                            autoLaunchSupported: settings.autoLaunchSupported,
                            sendShortcut: settings.sendShortcut,
                            origin: window.location.protocol
                        };
                    }
                    return null;
                })()`,
                awaitPromise: true,
                returnByValue: true
            });
            if (res.exceptionDetails) {
                throw new Error(`${label} eval exception: ` + JSON.stringify(res.exceptionDetails));
            }
            if (res.result && res.result.value && typeof res.result.value.codeLen === 'number') {
                state = res.result.value;
                break;
            }
            await new Promise((r) => setTimeout(r, 250));
        }

        if (!state) {
            throw new Error(`${label} UI failed to initialize:\n${out}`);
        }
        if (!state.usesHostedWebUrl) {
            throw new Error(`${label} QR pairing link did not use hosted URL: ${state.pairingLinkPrefix}`);
        }
        if (errors.length > 0) {
            throw new Error(`${label} console/CSP errors:\n` + errors.join('\n'));
        }
        console.log(`${label} VERIFIED:`, state);
        cdp.close();
    } finally {
        if (process.platform === 'win32') {
            try {
                execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: 'ignore' });
            } catch (_e) {}
        } else {
            try {
                proc.kill('SIGKILL');
            } catch (_e) {}
        }
    }
}

const electronDir = path.join(ROOT_DIR, 'electron');
if (process.platform === 'win32') {
    await verifyLaunch(
        'ELECTRON DEV (npm start)',
        'cmd.exe',
        ['/c', 'npm', 'start', '--', '--remote-debugging-port=9235'],
        electronDir,
        9235
    );
    const packagedExe = path.join(electronDir, 'dist', 'win-unpacked', 'Clipbridge.exe');
    if (fs.existsSync(packagedExe)) {
        await verifyLaunch(
            'ELECTRON PACKAGED (Clipbridge.exe)',
            packagedExe,
            ['--remote-debugging-port=9236'],
            electronDir,
            9236
        );
    }
} else {
    await verifyLaunch(
        'ELECTRON DEV (npm start)',
        'npx',
        ['electron', '.', '--no-sandbox', '--remote-debugging-port=9235'],
        electronDir,
        9235
    );
}
console.log('ALL ELECTRON VERIFICATIONS PASSED WITH 0 ERRORS');

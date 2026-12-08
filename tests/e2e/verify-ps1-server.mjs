import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';
import { ROOT_DIR } from './e2e-helper.mjs';

if (process.platform !== 'win32') {
    console.log('SKIPPING verify-ps1-server.mjs: requires Windows PowerShell HttpListener.');
    process.exit(0);
}

const TEST_PORT = Number(process.env.CLIPBRIDGE_PS1_PORT || 18480);
const psScript = path.join(ROOT_DIR, 'start-server.ps1');

const psProc = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScript, '-Port', String(TEST_PORT), '-NoBrowser'],
    {
        cwd: ROOT_DIR,
        stdio: ['ignore', 'pipe', 'pipe']
    }
);

let logs = '';
psProc.stdout.on('data', (d) => {
    logs += d.toString();
});
psProc.stderr.on('data', (d) => {
    logs += d.toString();
});

function rawRequest(method, urlPath) {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port: TEST_PORT,
                method,
                path: urlPath
            },
            (res) => {
                res.resume();
                res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
            }
        );
        req.on('error', reject);
        req.end();
    });
}

async function waitUntilListening() {
    const start = Date.now();
    while (Date.now() - start < 10000) {
        try {
            const res = await rawRequest('GET', '/');
            if (res.status === 200) return;
        } catch (_e) {}
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('start-server.ps1 did not start listening in time:\n' + logs);
}

try {
    await waitUntilListening();

    const allowed = [
        '/',
        '/index.html',
        '/styles.css',
        '/app.js',
        '/security.js',
        '/src/crypto.js',
        '/src/network.js',
        '/src/clipboard.js',
        '/src/scanner.js',
        '/src/ui.js',
        '/sw.js',
        '/manifest.json',
        '/assets/icon.svg',
        '/vendor/mqtt.min.js',
        '/vendor/qrcode.min.js',
        '/vendor/jsQR.js'
    ];
    for (const p of allowed) {
        const res = await rawRequest('GET', p);
        assert.equal(res.status, 200, `Expected 200 for ${p}, got ${res.status}`);
        assert.equal(res.headers['access-control-allow-origin'], undefined);
        assert.equal(res.headers['x-content-type-options'], 'nosniff');
        assert.equal(res.headers['x-frame-options'], 'DENY');
        console.log(`ALLOWED 200: ${p}`);
    }

    const blocked = [
        '/.cert/key.pem',
        '/server.js',
        '/start-server.ps1',
        '/.git/HEAD',
        '/electron/main.js',
        '/tests/security.test.js',
        '/../server.js',
        '/%2e%2e/.cert/key.pem',
        '/%2e%2e/index.html',
        '/foo/../index.html',
        '/package.json'
    ];
    for (const p of blocked) {
        const res = await rawRequest('GET', p);
        assert.ok(
            res.status === 404 || res.status === 400 || res.status === 403,
            `Expected blocked status for ${p}, got ${res.status}`
        );
        console.log(`BLOCKED ${res.status}: ${p}`);
    }

    const postRes = await rawRequest('POST', '/index.html');
    assert.equal(postRes.status, 405);
    console.log('BLOCKED 405: POST /index.html');
} finally {
    psProc.kill('SIGKILL');
}

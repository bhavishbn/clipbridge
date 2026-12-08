'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

function read(relPath) {
    return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

test('no Math.random or innerHTML in application scripts', () => {
    for (const file of ['app.js', 'security.js']) {
        const src = read(file);
        assert.equal(/\bMath\.random\s*\(/.test(src), false, `${file} must not use Math.random`);
        assert.equal(/\.innerHTML\b/.test(src), false, `${file} must not use innerHTML`);
    }
});

test('index.html has strict CSP, no unpinned CDN scripts, and no inline styles', () => {
    const html = read('index.html');
    assert.match(html, /http-equiv="Content-Security-Policy"/);
    assert.equal(html.includes('unpkg.com/mqtt'), false);
    assert.equal(html.includes('cdnjs.cloudflare.com'), false);
    assert.equal(html.includes('unsafe-inline'), false);
    assert.equal(html.includes('unsafe-eval'), false);
    assert.equal(/\sstyle="/.test(html), false, 'index.html must not contain inline style attributes');
    assert.ok(html.includes('src="vendor/mqtt.min.js"'));
    assert.ok(html.includes('src="vendor/qrcode.min.js"'));
    assert.ok(html.includes('src="security.js"'));
});

test('Electron mainWindow enforces sandbox, contextIsolation, preload, and no nodeIntegration', () => {
    const mainJs = read('electron/main.js');
    assert.match(mainJs, /nodeIntegration:\s*false/);
    assert.match(mainJs, /contextIsolation:\s*true/);
    assert.match(mainJs, /sandbox:\s*true/);
    assert.equal(/enableRemoteModule/.test(mainJs), false);
    assert.match(mainJs, /preload:\s*path\.join\(__dirname,\s*'preload\.js'\)/);

    const preloadJs = read('electron/preload.js');
    assert.match(preloadJs, /contextBridge\.exposeInMainWorld/);
});

test('start-server.ps1 uses public allowlist and forbids wildcard CORS', () => {
    const ps1 = read('start-server.ps1');
    assert.ok(ps1.includes('$publicFiles'));
    assert.ok(ps1.includes('security.js'));
    assert.ok(ps1.includes('vendor\\mqtt.min.js'));
    assert.equal(ps1.includes('Access-Control-Allow-Origin'), false);
});

test('Electron and GitHub Pages deploy configs include security.js, preload.js, and vendor/', () => {
    const pkg = JSON.parse(read('electron/package.json'));
    assert.ok(pkg.build.files.includes('security.js'));
    assert.ok(pkg.build.files.includes('preload.js'));
    assert.ok(pkg.build.files.includes('vendor/**'));
    assert.equal(pkg.devDependencies.electron.startsWith('^'), false);
    assert.equal(pkg.devDependencies['electron-builder'].startsWith('^'), false);

    const deployYml = read('.github/workflows/deploy.yml');
    assert.ok(deployYml.includes('security.js'));
    assert.ok(deployYml.includes('vendor/mqtt.min.js'));
    assert.ok(deployYml.includes('vendor/qrcode.min.js'));
});

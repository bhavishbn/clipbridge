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
    const srcFiles = fs.existsSync(path.join(ROOT_DIR, 'src'))
        ? fs
              .readdirSync(path.join(ROOT_DIR, 'src'))
              .filter((f) => f.endsWith('.js'))
              .map((f) => path.join('src', f))
        : [];
    for (const file of ['app.js', 'security.js', ...srcFiles]) {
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
    const hasPreload = pkg.build.files.includes('preload.js');
    const rootMapping = pkg.build.files.find(
        (entry) => typeof entry === 'object' && entry && Array.isArray(entry.filter)
    );
    assert.ok(hasPreload, 'electron/package.json must bundle preload.js');
    assert.ok(rootMapping, 'electron/package.json must bundle root web files via from/to mapping');
    assert.ok(rootMapping.filter.includes('security.js'));
    assert.ok(rootMapping.filter.includes('vendor/**'));
    assert.ok(rootMapping.filter.includes('assets/**'));
    assert.equal(pkg.devDependencies.electron.startsWith('^'), false);
    assert.equal(pkg.devDependencies['electron-builder'].startsWith('^'), false);

    const deployYml = read('.github/workflows/deploy.yml');
    assert.ok(deployYml.includes('security.js'));
    assert.ok(deployYml.includes('vendor/mqtt.min.js'));
    assert.ok(deployYml.includes('vendor/qrcode.min.js'));
});

test('Phase 2 assets/icon.png exists as valid PNG and Electron watches focused + unfocused clipboard with hosted URL', () => {
    const iconBytes = fs.readFileSync(path.join(ROOT_DIR, 'assets/icon.png'));
    assert.ok(iconBytes.length > 1000, 'assets/icon.png should be a real PNG');
    assert.deepEqual(Array.from(iconBytes.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const mainJs = read('electron/main.js');
    assert.equal(mainJs.includes('!mainWindow.isFocused()'), false, 'main.js must monitor clipboard even when focused');
    assert.ok(mainJs.includes("app.isPackaged ? __dirname : path.join(__dirname, '..')"));

    const preloadJs = read('electron/preload.js');
    assert.ok(preloadJs.includes('hostedWebUrl'));
    assert.ok(preloadJs.includes('https://bhavishbn.github.io/clipbridge/'));
});

test('Phase 3 PWA manifest, real PNG icons, service worker, and jsQR fallback are configured for subpaths', () => {
    const manifest = JSON.parse(read('manifest.json'));
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    assert.equal(manifest.id, './');
    assert.ok(manifest.share_target);
    assert.equal(manifest.share_target.method, 'POST');
    assert.equal(manifest.share_target.action, './share-target');

    const icon192 = manifest.icons.find((i) => i.sizes === '192x192' && i.type === 'image/png');
    const icon512 = manifest.icons.find((i) => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'any');
    const iconMask = manifest.icons.find(
        (i) => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'maskable'
    );
    assert.ok(icon192 && icon512 && iconMask, 'manifest must list real 192, 512, and maskable PNG icons');

    for (const iconPath of [icon192.src, icon512.src, iconMask.src]) {
        const bytes = fs.readFileSync(path.join(ROOT_DIR, iconPath));
        assert.deepEqual(Array.from(bytes.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    }

    const html = read('index.html');
    assert.ok(html.includes('src="vendor/jsQR.js"'));
    assert.ok(read('sw.js').includes("CACHE_NAME = 'clipbridge-shell-v1'"));
    const deployYml = read('.github/workflows/deploy.yml');
    assert.ok(deployYml.includes('sw.js'));
    assert.ok(deployYml.includes('jsQR.js'));
    assert.ok(deployYml.includes('icon-maskable-512.png'));
});

test('Phase 4 Electron desktop features and custom wss broker CSP are wired', () => {
    const mainJs = read('electron/main.js');
    assert.ok(mainJs.includes('new Tray('));
    assert.ok(mainJs.includes('globalShortcut.register'));
    assert.ok(mainJs.includes('setLoginItemSettings'));

    const preloadJs = read('electron/preload.js');
    assert.ok(preloadJs.includes('onDesktopAction'));
    assert.ok(preloadJs.includes('setAutoLaunch'));

    const html = read('index.html');
    assert.ok(html.includes("connect-src 'self' wss: ws://localhost:* ws://127.0.0.1:*"));
    assert.ok(html.includes('id="filePickerInput"'));
    assert.ok(html.includes('id="brokerUrlInput"'));
    assert.ok(html.includes('id="persistHistoryToggle"'));
});

test('Phase 5 UI/UX supports light/dark themes, reduced motion, a11y landmarks/ARIA, and replaces emoji icons with SVGs', () => {
    const html = read('index.html');
    const css = read('styles.css');
    const appJs = read('app.js');

    assert.ok(html.includes('href="#mainContent"'), 'Skip link must target main content');
    assert.ok(html.includes('id="themeToggleBtn"'), 'Theme toggle button must exist');
    assert.ok(
        html.includes('id="toastRegion"') && html.includes('aria-live="polite"'),
        'Toast ARIA live region must exist'
    );
    assert.ok(
        html.includes('id="statusIndicator"') && html.includes('role="status"'),
        'Status indicator must expose role="status"'
    );
    assert.ok(
        html.includes('role="dialog"') && html.includes('aria-modal="true"'),
        'Download modal must be an accessible dialog'
    );
    assert.ok(
        html.includes('id="connectError"') && html.includes('role="alert"'),
        'Connect error region must expose role="alert"'
    );
    assert.equal(html.includes('background-blobs'), false, 'Decorative floating blobs must be removed');

    const emojiRegex = /[\u{1F300}-\u{1FAFF}]/u;
    assert.equal(emojiRegex.test(html), false, 'index.html must use SVGs instead of emoji icons');
    assert.equal(emojiRegex.test(appJs), false, 'app.js must use SVGs instead of emoji icons');

    assert.ok(
        /\[data-theme=['"]dark['"]\]/.test(css) && /\[data-theme=['"]light['"]\]/.test(css),
        'Dark and light theme tokens must exist'
    );
    assert.ok(css.includes(':focus-visible'), 'Visible keyboard focus styles must exist');
    assert.ok(css.includes('prefers-reduced-motion: reduce'), 'Reduced motion media query must exist');
    assert.ok(
        css.includes('.empty-state') && css.includes('.inline-error'),
        'Empty and inline error state styles must exist'
    );
});

test('Phase 6 module split files are included in index.html, SW, server allowlists, Electron, and deploy workflow', () => {
    const html = read('index.html');
    const sw = read('sw.js');
    const serverJs = read('server.js');
    const ps1 = read('start-server.ps1');
    const electronPkg = JSON.parse(read('electron/package.json'));
    const deployYml = read('.github/workflows/deploy.yml');
    const modules = ['crypto.js', 'network.js', 'clipboard.js', 'scanner.js', 'ui.js'];

    for (const mod of modules) {
        assert.ok(fs.existsSync(path.join(ROOT_DIR, 'src', mod)), `Missing src/${mod}`);
        assert.ok(html.includes(`src/${mod}`), `index.html missing src/${mod}`);
        assert.ok(sw.includes(`./src/${mod}`), `sw.js missing ./src/${mod}`);
        assert.ok(serverJs.includes(`/src/${mod}`), `server.js missing /src/${mod}`);
        assert.ok(ps1.includes(`/src/${mod}`), `start-server.ps1 missing /src/${mod}`);
    }
    const rootMapping = electronPkg.build.files.find(
        (entry) => typeof entry === 'object' && entry && Array.isArray(entry.filter)
    );
    assert.ok(rootMapping.filter.includes('src/**'), 'electron/package.json must include src/**');
    assert.ok(deployYml.includes('src/*.js'), 'deploy.yml must copy src/*.js');
    assert.ok(fs.existsSync(path.join(ROOT_DIR, 'LICENSE')), 'MIT LICENSE file must exist');
});

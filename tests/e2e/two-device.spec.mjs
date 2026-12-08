import http from 'node:http';
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { ROOT_DIR } from './e2e-helper.mjs';

const require = createRequire(import.meta.url);
const { createRequestHandler } = require(`${ROOT_DIR}/server.js`);

let server;
let baseUrl;

test.beforeAll(async () => {
    server = http.createServer(createRequestHandler(ROOT_DIR));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}/`;
});

test.afterAll(async () => {
    if (server) {
        await new Promise((resolve) => server.close(resolve));
    }
});

test('two devices pair via E2EE mutual SAS, sync ciphertext-only clipboard & files, prevent XSS/echo, and disconnect on trust revoke', async ({
    browser
}) => {
    const errors = [];
    const hostContext = await browser.newContext({
        permissions: ['clipboard-read', 'clipboard-write']
    });
    const guestContext = await browser.newContext({
        permissions: ['clipboard-read', 'clipboard-write']
    });

    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    for (const [label, page] of [
        ['host', hostPage],
        ['guest', guestPage]
    ]) {
        page.on('pageerror', (err) => errors.push(`${label} pageerror: ${err.message}`));
        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                errors.push(`${label} console.error: ${msg.text()}`);
            }
        });
    }

    const hostWsFrames = [];
    hostPage.on('websocket', (ws) => {
        ws.on('framesent', (frame) => {
            const txt = typeof frame.payload === 'string' ? frame.payload : Buffer.from(frame.payload).toString('utf8');
            hostWsFrames.push(txt);
        });
    });

    // 1. Host opens app and generates 256-bit pairing code + QR
    await hostPage.goto(baseUrl);
    await expect(hostPage.locator('#myPeerId')).toHaveText(/^[A-Za-z0-9_-]{43}$/);
    await expect(hostPage.locator('#statusText')).toContainText('Waiting for partner');
    const pairingLink = await hostPage.locator('#pairingLink').getAttribute('href');
    const hostCode = await hostPage.locator('#myPeerId').textContent();
    expect(pairingLink).toContain(`#k=${hostCode}`);

    // 2. Guest joins via #k= fragment URL (fragment must be stripped immediately)
    await guestPage.goto(pairingLink);
    await expect(guestPage.locator('#verificationPanel')).toBeVisible();
    await expect(hostPage.locator('#verificationPanel')).toBeVisible();

    const guestUrlAfterLoad = guestPage.url();
    expect(guestUrlAfterLoad).not.toContain('#k=');

    const guestSas = await guestPage.locator('#sasCode').textContent();
    const hostSas = await hostPage.locator('#sasCode').textContent();
    expect(guestSas).toMatch(/^\d{3}-\d{3}$/);
    expect(guestSas).toBe(hostSas);

    // Confirm SAS on both devices
    await guestPage.locator('#confirmSasBtn').click();
    await hostPage.locator('#confirmSasBtn').click();

    await expect(hostPage.locator('#clipboardPanel')).toBeVisible();
    await expect(guestPage.locator('#clipboardPanel')).toBeVisible();
    await expect(hostPage.locator('#statusText')).toContainText('Connected & E2EE Verified');
    await expect(guestPage.locator('#statusText')).toContainText('Connected & E2EE Verified');
    await expect(hostPage.locator('#historyStack .empty-state')).toBeVisible();

    // 3. Ciphertext-only wire check & XSS payload neutralization
    const xssSecret = 'TopSecretPlaywright-<img src=x onerror=window.__xss=1>';
    const frameStartIdx = hostWsFrames.length;
    await hostPage.locator('#quickSendInput').fill(xssSecret);
    await hostPage.locator('#quickSendBtn').click();

    await expect(guestPage.locator('#historyStack .history-text').first()).toHaveText(xssSecret);
    const xssFired = await guestPage.evaluate(() => Boolean(window.__xss));
    expect(xssFired).toBe(false);

    const sentSinceSecret = hostWsFrames.slice(frameStartIdx).join('\n');
    expect(sentSinceSecret).not.toContain('TopSecretPlaywright');
    expect(sentSinceSecret).not.toContain('<img src=x');
    expect(sentSinceSecret).not.toContain(hostCode);

    // 4. Echo suppression & zero idle heartbeat loop check
    await guestPage.locator('#autoSendToggle').click();
    const idleStartCount = hostWsFrames.length;
    await hostPage.waitForTimeout(2500);
    const idleFramesSent = hostWsFrames.length - idleStartCount;
    expect(idleFramesSent).toBeLessThanOrEqual(1);
    await expect(hostPage.locator('#historyStack .history-item')).toHaveCount(1);
    await guestPage.locator('#autoSendToggle').click();

    // 5. Chunked encrypted file transfer + verification
    const payloadBytes = Buffer.alloc(240 * 1024);
    for (let i = 0; i < payloadBytes.length; i += 1) {
        payloadBytes[i] = (i * 13 + 7) & 255;
    }
    await hostPage.locator('#filePickerInput').setInputFiles({
        name: 'pw-sync-check.bin',
        mimeType: 'application/octet-stream',
        buffer: payloadBytes
    });
    await expect(guestPage.locator('#historyStack .history-file span').first()).toContainText('pw-sync-check.bin');

    // 6. Theme toggle check (respects OS default light/dark, toggles both ways)
    const initialTheme = await hostPage.locator('html').getAttribute('data-theme');
    const toggledTheme = initialTheme === 'light' ? 'dark' : 'light';
    await hostPage.locator('#themeToggleBtn').click();
    await expect(hostPage.locator('html')).toHaveAttribute('data-theme', toggledTheme);
    await hostPage.locator('#themeToggleBtn').click();
    await expect(hostPage.locator('html')).toHaveAttribute('data-theme', initialTheme);

    // 7. Remember Trusted Device + Revoke immediately disconnects & rotates
    await hostPage.locator('#trustDeviceBtn').click();
    await expect(hostPage.locator('#trustedCount')).toHaveText('1');
    await hostPage.locator('#trustedDevicesCard summary').click();
    await hostPage.locator('#trustedDevicesList .danger-btn').click();

    await expect(hostPage.locator('#clipboardPanel')).toBeHidden();
    await expect(hostPage.locator('#trustedCount')).toHaveText('0');
    await expect(hostPage.locator('#myPeerId')).not.toHaveText(hostCode);
    await expect(guestPage.locator('#clipboardPanel')).toBeHidden();

    expect(errors).toEqual([]);

    await hostContext.close();
    await guestContext.close();
});

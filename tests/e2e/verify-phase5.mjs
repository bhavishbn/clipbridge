import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evalJs, waitFor, startStaticServer, launchHeadlessChrome } from './e2e-helper.mjs';

async function dispatchKey(cdp, sessionId, key, code, keyCode, modifiers = 0) {
    await cdp.send(
        'Input.dispatchKeyEvent',
        {
            type: 'keyDown',
            key,
            code,
            windowsVirtualKeyCode: keyCode,
            nativeVirtualKeyCode: keyCode,
            modifiers
        },
        sessionId
    );
    await cdp.send(
        'Input.dispatchKeyEvent',
        {
            type: 'keyUp',
            key,
            code,
            windowsVirtualKeyCode: keyCode,
            nativeVirtualKeyCode: keyCode,
            modifiers
        },
        sessionId
    );
}

const outDir = process.env.CLIPBRIDGE_SCREENSHOT_DIR || os.tmpdir();
const { server, baseUrl } = await startStaticServer();
const { cdp, cleanup } = await launchHeadlessChrome('clipbridge-phase5-');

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
    await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false },
        hostSession
    );
    await cdp.send('Page.navigate', { url: baseUrl }, hostSession);

    await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        /^[A-Za-z0-9_-]{43}$/.test(document.getElementById('myPeerId')?.textContent || '') &&
        document.getElementById('statusText')?.textContent?.includes('Waiting for partner') &&
        document.getElementById('qrcode')?.getAttribute('aria-busy') === 'false'
    `
            ),
        25000,
        'Host initialized'
    );

    const contrastScript = `
        (() => {
            function parseRgb(str) {
                const m = /rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/.exec(str);
                if (!m) return [0, 0, 0, 1];
                return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
            }
            function composite(fg, bg) {
                const a = fg[3];
                return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
            }
            function lum(rgb) {
                const s = rgb.map((v) => {
                    const c = v / 255;
                    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
                });
                return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
            }
            function ratio(c1, c2) {
                const l1 = lum(c1), l2 = lum(c2);
                return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            }
            function effectiveBg(el) {
                let cur = el;
                const stack = [];
                while (cur) {
                    const c = parseRgb(getComputedStyle(cur).backgroundColor);
                    if (c[3] > 0) stack.unshift(c);
                    cur = cur.parentElement;
                }
                let rgb = [0, 0, 0];
                for (const layer of stack) rgb = composite(layer, rgb);
                return rgb;
            }
            function checkEl(sel) {
                const el = document.querySelector(sel);
                const fg = composite(parseRgb(getComputedStyle(el).color), effectiveBg(el));
                const bg = effectiveBg(el);
                return Number(ratio(fg, bg).toFixed(2));
            }
            return {
                theme: document.documentElement.getAttribute('data-theme'),
                h1Contrast: checkEl('h1'),
                subtitleContrast: checkEl('.subtitle'),
                hintContrast: checkEl('.card-footnote'),
                primaryBtnContrast: checkEl('#connectBtn'),
                secondaryBtnContrast: checkEl('#copyLinkBtn'),
                badgeContrast: checkEl('.badge'),
                hasEmoji: /[\\u{1F300}-\\u{1FAFF}]/u.test(document.body.innerText),
                hasBlobs: Boolean(document.querySelector('.background-blobs'))
            };
        })()
    `;

    const darkMetrics = await evalJs(cdp, hostSession, contrastScript);
    for (const [k, v] of Object.entries(darkMetrics)) {
        if (k.endsWith('Contrast') && v < 4.5) throw new Error(`Dark theme contrast too low on ${k}: ${v}`);
    }
    if (darkMetrics.hasEmoji || darkMetrics.hasBlobs) throw new Error('Emoji or blobs found in dark theme UI');
    console.log('DARK THEME VERIFIED:', darkMetrics);

    await evalJs(cdp, hostSession, `document.getElementById('themeToggleBtn').click()`);
    await new Promise((r) => setTimeout(r, 250));
    const lightMetrics = await evalJs(cdp, hostSession, contrastScript);
    if (lightMetrics.theme !== 'light') throw new Error('Theme did not switch to light');
    for (const [k, v] of Object.entries(lightMetrics)) {
        if (k.endsWith('Contrast') && v < 4.5) throw new Error(`Light theme contrast too low on ${k}: ${v}`);
    }
    console.log('LIGHT THEME VERIFIED:', lightMetrics);

    if (process.env.CLIPBRIDGE_SAVE_SCREENSHOTS === '1') {
        const lightShot = await cdp.send('Page.captureScreenshot', { format: 'png' }, hostSession);
        fs.writeFileSync(path.join(outDir, 'main-ui-light.png'), Buffer.from(lightShot.data, 'base64'));
    }

    await cdp.send('Page.reload', {}, hostSession);
    const reloadedHost = await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `
        /^[A-Za-z0-9_-]{43}$/.test(document.getElementById('myPeerId')?.textContent || '') && document.getElementById('statusText')?.textContent?.includes('Waiting for partner')
            ? {
                code: document.getElementById('myPeerId').textContent,
                link: document.getElementById('pairingLink').href,
                theme: document.documentElement.getAttribute('data-theme'),
                themeMeta: document.querySelector('meta[name="theme-color"]').getAttribute('content')
            } : null
    `
            ),
        25000,
        'Host reloaded with persisted light theme'
    );
    if (reloadedHost.theme !== 'light' || reloadedHost.themeMeta !== '#f3f5f9')
        throw new Error('Theme did not persist across reload');

    await evalJs(
        cdp,
        hostSession,
        `document.getElementById('downloadAppBtn').focus(); document.getElementById('downloadAppBtn').click();`
    );
    const modalOpenCheck = await evalJs(
        cdp,
        hostSession,
        `({
        open: !document.getElementById('downloadModal').classList.contains('hidden'),
        activeId: document.activeElement?.id
    })`
    );
    if (!modalOpenCheck.open || modalOpenCheck.activeId !== 'closeModal') throw new Error('Modal failed focus move');
    await dispatchKey(cdp, hostSession, 'Escape', 'Escape', 27);
    const modalCloseCheck = await evalJs(
        cdp,
        hostSession,
        `({
        closed: document.getElementById('downloadModal').classList.contains('hidden'),
        returnedFocusId: document.activeElement?.id
    })`
    );
    if (!modalCloseCheck.closed || modalCloseCheck.returnedFocusId !== 'downloadAppBtn')
        throw new Error('Escape failed focus restore');

    await evalJs(
        cdp,
        hostSession,
        `
        (() => {
            const inp = document.getElementById('targetPeerId');
            inp.focus();
            inp.value = 'short-bad';
        })()
    `
    );
    await dispatchKey(cdp, hostSession, 'Enter', 'Enter', 13);
    const inlineConnectErr = await evalJs(
        cdp,
        hostSession,
        `({
        visible: !document.getElementById('connectError').classList.contains('hidden'),
        role: document.getElementById('connectError').getAttribute('role')
    })`
    );
    if (!inlineConnectErr.visible || inlineConnectErr.role !== 'alert') throw new Error('Inline connect error failed');

    await evalJs(
        cdp,
        hostSession,
        `
        (() => {
            document.getElementById('brokerSettingsCard').open = true;
            const b = document.getElementById('brokerUrlInput');
            b.focus();
            b.value = 'ws://remote.example:8084';
        })()
    `
    );
    await dispatchKey(cdp, hostSession, 'Enter', 'Enter', 13);
    const inlineBrokerErr = await evalJs(
        cdp,
        hostSession,
        `({
        visible: !document.getElementById('brokerError').classList.contains('hidden'),
        toastRole: document.querySelector('.notification--error')?.getAttribute('role')
    })`
    );
    if (!inlineBrokerErr.visible || inlineBrokerErr.toastRole !== 'alert')
        throw new Error('Inline broker error failed');
    console.log('KEYBOARD, MODAL FOCUS, & INLINE ERRORS VERIFIED');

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
    await cdp.send(
        'Emulation.setEmulatedMedia',
        {
            features: [
                { name: 'prefers-color-scheme', value: 'light' },
                { name: 'prefers-reduced-motion', value: 'reduce' }
            ]
        },
        guestSession
    );
    await cdp.send('Page.navigate', { url: reloadedHost.link }, guestSession);

    await waitFor(
        () =>
            evalJs(
                cdp,
                guestSession,
                `!document.getElementById('verificationPanel')?.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(document.getElementById('sasCode')?.textContent || '')`
            ),
        25000,
        'Guest SAS'
    );
    await waitFor(
        () =>
            evalJs(
                cdp,
                hostSession,
                `!document.getElementById('verificationPanel')?.classList.contains('hidden') && /^\\d{3}-\\d{3}$/.test(document.getElementById('sasCode')?.textContent || '')`
            ),
        25000,
        'Host SAS'
    );

    const guestEmulationCheck = await evalJs(
        cdp,
        guestSession,
        `({
        autoLightTheme: document.documentElement.getAttribute('data-theme'),
        bodyTransition: getComputedStyle(document.body).transitionDuration
    })`
    );
    if (guestEmulationCheck.autoLightTheme !== 'light' || parseFloat(guestEmulationCheck.bodyTransition) > 0.001) {
        throw new Error('Media query light / reduced-motion check failed: ' + JSON.stringify(guestEmulationCheck));
    }
    console.log('PREFERS-COLOR-SCHEME & REDUCED-MOTION VERIFIED:', guestEmulationCheck);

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
        'Paired'
    );

    const initialEmpty = await evalJs(
        cdp,
        hostSession,
        `({
        hasEmptyState: Boolean(document.querySelector('#historyStack .empty-state')),
        itemCount: document.querySelectorAll('#historyStack .history-item').length,
        hasEmoji: /[\\u{1F300}-\\u{1FAFF}]/u.test(document.getElementById('clipboardPanel').innerText)
    })`
    );
    if (!initialEmpty.hasEmptyState || initialEmpty.itemCount !== 0 || initialEmpty.hasEmoji)
        throw new Error('Initial empty state check failed');

    await evalJs(
        cdp,
        hostSession,
        `
        (() => {
            document.getElementById('quickSendInput').value = 'Phase5 UI & a11y verification message';
            document.getElementById('quickSendBtn').click();
        })()
    `
    );
    await waitFor(
        () => evalJs(cdp, hostSession, `document.querySelectorAll('#historyStack .history-item').length === 1`),
        10000,
        'Quick send rendered'
    );

    const searchEmptyCheck = await evalJs(
        cdp,
        hostSession,
        `
        (() => {
            const s = document.getElementById('historySearchInput');
            s.value = 'no-match-zzz';
            s.dispatchEvent(new Event('input'));
            const clearBtn = document.querySelector('#historyStack .empty-state button');
            if (clearBtn) clearBtn.click();
            return { hadClearBtn: Boolean(clearBtn), restoredCount: document.querySelectorAll('#historyStack .history-item').length };
        })()
    `
    );
    if (!searchEmptyCheck.hadClearBtn || searchEmptyCheck.restoredCount !== 1)
        throw new Error('Search empty state clear recovery failed');
    console.log('EMPTY STATES VERIFIED:', { initialEmpty, searchEmptyCheck });

    await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width: 375, height: 812, deviceScaleFactor: 2, mobile: true },
        guestSession
    );
    await new Promise((r) => setTimeout(r, 200));
    const mobileCheck = await evalJs(
        cdp,
        guestSession,
        `({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        noOverflow: document.documentElement.scrollWidth <= window.innerWidth
    })`
    );
    if (!mobileCheck.noOverflow) throw new Error('Mobile horizontal overflow detected: ' + JSON.stringify(mobileCheck));
    console.log('MOBILE VIEWPORT VERIFIED:', mobileCheck);

    if (errors.length > 0) throw new Error('Browser console/CSP errors observed:\n' + errors.join('\n'));
    console.log('PHASE 5 UI/UX & A11Y E2E PASSED WITH 0 ERRORS');
} finally {
    cleanup();
    server.close();
}

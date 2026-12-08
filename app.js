document.addEventListener('DOMContentLoaded', () => {
    const sec = window.ClipbridgeSecurity;
    if (!sec) {
        console.error('Clipbridge security module failed to load');
        return;
    }

    // UI Elements
    const myPeerIdEl = document.getElementById('myPeerId');
    const copyIdBtn = document.getElementById('copyIdBtn');
    const rotateCodeBtn = document.getElementById('rotateCodeBtn');
    const pairingExpiryEl = document.getElementById('pairingExpiry');
    const qrcodeContainer = document.getElementById('qrcode');
    const targetPeerIdInput = document.getElementById('targetPeerId');
    const connectBtn = document.getElementById('connectBtn');
    const pairingLink = document.getElementById('pairingLink');
    const copyLinkBtn = document.getElementById('copyLinkBtn');
    const scanBtn = document.getElementById('scanBtn');
    const stopScanBtn = document.getElementById('stopScanBtn');
    const scannerPanel = document.getElementById('scannerPanel');
    const scannerVideo = document.getElementById('scannerVideo');
    const scannerHint = document.getElementById('scannerHint');
    const qrImageBtn = document.getElementById('qrImageBtn');
    const qrImageInput = document.getElementById('qrImageInput');
    const connectError = document.getElementById('connectError');
    const themeToggleBtn = document.getElementById('themeToggleBtn');
    const themeIconSun = document.getElementById('themeIconSun');
    const themeIconMoon = document.getElementById('themeIconMoon');
    const themeToggleText = document.getElementById('themeToggleText');
    const toastRegion = document.getElementById('toastRegion');
    const statusIndicator = document.getElementById('statusIndicator');
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');

    const sharedBanner = document.getElementById('sharedBanner');
    const sharedBannerText = document.getElementById('sharedBannerText');
    const sendSharedBtn = document.getElementById('sendSharedBtn');
    const discardSharedBtn = document.getElementById('discardSharedBtn');

    const unlockHistoryBanner = document.getElementById('unlockHistoryBanner');
    const openUnlockHistoryBtn = document.getElementById('openUnlockHistoryBtn');
    const wipeSavedHistoryBtn = document.getElementById('wipeSavedHistoryBtn');
    const historyPassphraseBox = document.getElementById('historyPassphraseBox');
    const passphrasePromptLabel = document.getElementById('passphrasePromptLabel');
    const historyPassphraseInput = document.getElementById('historyPassphraseInput');
    const confirmPassphraseBtn = document.getElementById('confirmPassphraseBtn');
    const cancelPassphraseBtn = document.getElementById('cancelPassphraseBtn');
    const passphraseError = document.getElementById('passphraseError');

    const pairingContainer = document.getElementById('pairingContainer');
    const verificationPanel = document.getElementById('verificationPanel');
    const verifyTrustedBadge = document.getElementById('verifyTrustedBadge');
    const verifyPeerLabel = document.getElementById('verifyPeerLabel');
    const sasCodeEl = document.getElementById('sasCode');
    const verifyWaitStatus = document.getElementById('verifyWaitStatus');
    const confirmSasBtn = document.getElementById('confirmSasBtn');
    const rejectSasBtn = document.getElementById('rejectSasBtn');

    const trustedCountEl = document.getElementById('trustedCount');
    const trustedDevicesList = document.getElementById('trustedDevicesList');
    const brokerUrlInput = document.getElementById('brokerUrlInput');
    const saveBrokerBtn = document.getElementById('saveBrokerBtn');
    const resetBrokerBtn = document.getElementById('resetBrokerBtn');
    const brokerError = document.getElementById('brokerError');
    const desktopSettingsCard = document.getElementById('desktopSettingsCard');
    const autoLaunchToggle = document.getElementById('autoLaunchToggle');
    const desktopShortcutsInfo = document.getElementById('desktopShortcutsInfo');

    const connectionPanel = document.getElementById('connectionPanel');
    const clipboardPanel = document.getElementById('clipboardPanel');

    const statusDot = document.getElementById('statusDot');
    const statusText = document.getElementById('statusText');

    const sessionTrustStatus = document.getElementById('sessionTrustStatus');
    const trustDeviceBtn = document.getElementById('trustDeviceBtn');
    const historyStack = document.getElementById('historyStack');
    const pauseSyncBtn = document.getElementById('pauseSyncBtn');
    const autoSendToggle = document.getElementById('autoSendToggle');
    const persistHistoryToggle = document.getElementById('persistHistoryToggle');
    const syncBtn = document.getElementById('syncBtn');
    const copyLatestBtn = document.getElementById('copyLatestBtn');
    const sendFileBtn = document.getElementById('sendFileBtn');
    const filePickerInput = document.getElementById('filePickerInput');
    const disconnectBtn = document.getElementById('disconnectBtn');
    const quickSendInput = document.getElementById('quickSendInput');
    const quickSendBtn = document.getElementById('quickSendBtn');
    const historySearchInput = document.getElementById('historySearchInput');
    const clearHistoryBtn = document.getElementById('clearHistoryBtn');
    const transferProgressBox = document.getElementById('transferProgressBox');
    const transferLabel = document.getElementById('transferLabel');
    const transferProgressBar = document.getElementById('transferProgressBar');
    const cancelTransferBtn = document.getElementById('cancelTransferBtn');
    const syncHintText = document.getElementById('syncHintText');

    // Constants
    const DEFAULT_BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
    const HOSTED_WEB_URL = 'https://bhavishbn.github.io/clipbridge/';
    const BROKER_STORAGE_KEY = 'clipbridge_broker_url_v1';
    const TRUSTED_STORAGE_KEY = 'clipbridge_trusted_devices_v1';
    const HISTORY_STORAGE_KEY = 'clipbridge_encrypted_history_v1';
    const THEME_STORAGE_KEY = 'clipbridge_theme_v1';
    const PUBLISH_TIMEOUT_MS = 10000;
    const HEARTBEAT_INTERVAL_MS = 20000;
    const HEARTBEAT_TIMEOUT_MS = 90000;
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const MAX_UNPINNED_HISTORY = 50;

    // State
    const desktopApi = window.clipbridgeDesktop && window.clipbridgeDesktop.isDesktop
        ? window.clipbridgeDesktop
        : null;
    const myClientId = 'cb_' + sec.generateRandomId(8);

    let activeBrokerUrl = getConfiguredBrokerUrl();
    let identityKeyPair = null;
    let client = null;
    let isConnected = false;
    let activeRole = 'host'; // 'host' | 'guest'
    let hostController = sec.createHostController({ deviceLabel: getDeviceLabel() });
    let guestController = null;
    let activeSubscriptions = new Set();
    let pendingAutoPairingCode = null;
    let currentPairingUrl = '';
    let myLwtRecord = null;
    let partnerLwtVerifier = null;
    let partnerLwtDropped = false;
    let currentPeerIdentity = null;
    let currentPeerLabel = 'Partner';

    let history = [];
    let historySearchQuery = '';
    let persistHistoryEnabled = false;
    let historyPassphrase = null;
    let passphraseModalMode = null; // 'enable' | 'unlock'

    let partnerConnected = false;
    let syncPaused = false;
    let autoSendEnabled = false;
    let heartbeatInterval = null;
    let expiryInterval = null;
    let lastHeartbeat = 0;
    let clipboardCheckInterval = null;
    let lastClipboardContent = '';
    let lastImageVisualKey = '';
    let lastSentClipboardKey = '';
    let lastSentClipboardAt = 0;
    let lastAutoSendErrorKey = '';
    let clipboardReadInProgress = false;
    let cameraStream = null;
    let scanFrame = null;
    let scannerCanvas = null;
    let pendingSharedItem = null;

    let activeOutboundTransfer = null;
    const inboundTransfers = new Map();

    function getDeviceLabel() {
        if (desktopApi) {
            return 'Desktop App';
        }
        return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'Mobile Browser' : 'Web Browser';
    }

    function getPairingBaseUrl() {
        if (desktopApi && desktopApi.hostedWebUrl) {
            return desktopApi.hostedWebUrl;
        }
        if (window.location.origin && window.location.origin !== 'null' && window.location.protocol !== 'file:') {
            return `${window.location.origin}${window.location.pathname}`;
        }
        return HOSTED_WEB_URL;
    }

    function getConfiguredBrokerUrl() {
        try {
            const saved = localStorage.getItem(BROKER_STORAGE_KEY);
            if (saved) {
                return sec.validateBrokerUrl(saved);
            }
        } catch (_err) {
            // Fall back to default
        }
        return DEFAULT_BROKER_URL;
    }

    function clearElement(el) {
        while (el.firstChild) {
            el.removeChild(el.firstChild);
        }
    }

    function setInlineError(el, message) {
        if (!el) return;
        if (message) {
            el.textContent = message;
            el.classList.remove('hidden');
        } else {
            el.textContent = '';
            el.classList.add('hidden');
        }
    }

    function applyTheme(theme, persist = false) {
        const nextTheme = theme === 'light' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', nextTheme);
        if (themeColorMeta) {
            themeColorMeta.setAttribute('content', nextTheme === 'light' ? '#f3f5f9' : '#111827');
        }
        if (themeToggleBtn) {
            themeToggleBtn.setAttribute('aria-pressed', String(nextTheme === 'light'));
            themeToggleBtn.setAttribute(
                'aria-label',
                nextTheme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'
            );
        }
        if (themeIconSun && themeIconMoon && themeToggleText) {
            if (nextTheme === 'light') {
                themeIconSun.classList.add('hidden');
                themeIconMoon.classList.remove('hidden');
                themeToggleText.textContent = 'Dark';
            } else {
                themeIconSun.classList.remove('hidden');
                themeIconMoon.classList.add('hidden');
                themeToggleText.textContent = 'Light';
            }
        }
        if (persist) {
            try {
                localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
            } catch (_err) {}
        }
    }

    function initTheme() {
        let preferred = 'dark';
        try {
            const saved = localStorage.getItem(THEME_STORAGE_KEY);
            if (saved === 'light' || saved === 'dark') {
                preferred = saved;
            } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
                preferred = 'light';
            }
        } catch (_err) {
            if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
                preferred = 'light';
            }
        }
        applyTheme(preferred, false);
        if (themeToggleBtn) {
            themeToggleBtn.addEventListener('click', () => {
                const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
                applyTheme(current === 'light' ? 'dark' : 'light', true);
            });
        }
    }

    function createSvgIcon(paths, strokeColor = 'currentColor', size = 16) {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('width', String(size));
        svg.setAttribute('height', String(size));
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', strokeColor);
        svg.setAttribute('stroke-width', '1.75');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        paths.forEach((def) => {
            const node = document.createElementNS(SVG_NS, def.tag);
            Object.entries(def.attrs).forEach(([k, v]) => node.setAttribute(k, v));
            svg.appendChild(node);
        });
        return svg;
    }

    const COPY_ICON_PATHS = [
        { tag: 'rect', attrs: { x: '9', y: '9', width: '13', height: '13', rx: '2', ry: '2' } },
        { tag: 'path', attrs: { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' } }
    ];
    const CHECK_ICON_PATHS = [
        { tag: 'polyline', attrs: { points: '20 6 9 17 4 12' } }
    ];
    const DOWNLOAD_ICON_PATHS = [
        { tag: 'path', attrs: { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' } },
        { tag: 'polyline', attrs: { points: '7 10 12 15 17 10' } },
        { tag: 'line', attrs: { x1: '12', y1: '15', x2: '12', y2: '3' } }
    ];
    const PIN_ICON_PATHS = [
        { tag: 'line', attrs: { x1: '12', y1: '17', x2: '12', y2: '22' } },
        { tag: 'path', attrs: { d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z' } }
    ];
    const TRASH_ICON_PATHS = [
        { tag: 'polyline', attrs: { points: '3 6 5 6 21 6' } },
        { tag: 'path', attrs: { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' } },
        { tag: 'path', attrs: { d: 'M10 11v6' } },
        { tag: 'path', attrs: { d: 'M14 11v6' } }
    ];
    const FILE_ICON_PATHS = [
        { tag: 'path', attrs: { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' } },
        { tag: 'path', attrs: { d: 'M14 2v4a2 2 0 0 0 2 2h4' } }
    ];
    const SHIELD_CHECK_ICON_PATHS = [
        { tag: 'path', attrs: { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z' } },
        { tag: 'path', attrs: { d: 'm9 12 2 2 4-4' } }
    ];
    const INBOX_ICON_PATHS = [
        { tag: 'polyline', attrs: { points: '22 12 16 12 14 15 10 15 8 12 2 12' } },
        { tag: 'path', attrs: { d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z' } }
    ];
    const INFO_ICON_PATHS = [
        { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
        { tag: 'path', attrs: { d: 'M12 16v-4' } },
        { tag: 'path', attrs: { d: 'M12 8h.01' } }
    ];
    const CHECK_CIRCLE_ICON_PATHS = [
        { tag: 'path', attrs: { d: 'M22 11.08V12a10 10 0 1 1-5.93-9.14' } },
        { tag: 'polyline', attrs: { points: '22 4 12 14.01 9 11.01' } }
    ];
    const ALERT_CIRCLE_ICON_PATHS = [
        { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
        { tag: 'line', attrs: { x1: '12', x2: '12', y1: '8', y2: '12' } },
        { tag: 'line', attrs: { x1: '12', x2: '12.01', y1: '16', y2: '16' } }
    ];

    function setButtonIcon(btn, paths, strokeColor = 'currentColor') {
        clearElement(btn);
        btn.appendChild(createSvgIcon(paths, strokeColor));
    }

    function flashCopyFeedback(btn) {
        setButtonIcon(btn, CHECK_ICON_PATHS, 'var(--success)');
        setTimeout(() => {
            setButtonIcon(btn, COPY_ICON_PATHS, 'currentColor');
        }, 1200);
    }

    function formatBytes(bytes) {
        if (!Number.isFinite(bytes)) return '';
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }

    // Persistent ECDSA Device Identity (non-extractable CryptoKey in IndexedDB)
    async function loadOrCreateIdentityKeyPair() {
        if (typeof indexedDB === 'undefined') {
            return sec.generateIdentityKeyPair();
        }
        try {
            const db = await new Promise((resolve, reject) => {
                const req = indexedDB.open('clipbridge_identity_v1', 1);
                req.onupgradeneeded = () => {
                    if (!req.result.objectStoreNames.contains('keys')) {
                        req.result.createObjectStore('keys');
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });

            const existing = await new Promise((resolve, reject) => {
                const tx = db.transaction('keys', 'readonly');
                const getReq = tx.objectStore('keys').get('deviceIdentity');
                getReq.onsuccess = () => resolve(getReq.result || null);
                getReq.onerror = () => reject(getReq.error);
            });

            if (existing && existing.privateKey && existing.publicSpki && existing.fingerprint) {
                db.close();
                return existing;
            }

            const fresh = await sec.generateIdentityKeyPair();
            await new Promise((resolve, reject) => {
                const tx = db.transaction('keys', 'readwrite');
                tx.objectStore('keys').put(fresh, 'deviceIdentity');
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            db.close();
            return fresh;
        } catch (_err) {
            return sec.generateIdentityKeyPair();
        }
    }

    // Trusted Devices Store
    function loadTrustedDevices() {
        try {
            const raw = localStorage.getItem(TRUSTED_STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.filter((d) => (
                d &&
                typeof d === 'object' &&
                typeof d.fingerprint === 'string' &&
                typeof d.publicSpki === 'string' &&
                typeof d.label === 'string'
            ));
        } catch (_err) {
            return [];
        }
    }

    function saveTrustedDevices(list) {
        try {
            localStorage.setItem(TRUSTED_STORAGE_KEY, JSON.stringify(list));
        } catch (_err) {
            // Storage unavailable
        }
    }

    function findTrustedDevice(fingerprint) {
        if (!fingerprint) return null;
        return loadTrustedDevices().find((d) => d.fingerprint === fingerprint) || null;
    }

    function renderTrustedDevices() {
        const list = loadTrustedDevices();
        trustedCountEl.textContent = String(list.length);
        clearElement(trustedDevicesList);

        if (list.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state empty-state--compact';
            empty.appendChild(createSvgIcon(SHIELD_CHECK_ICON_PATHS, 'var(--text-muted)', 18));
            const msg = document.createElement('p');
            msg.className = 'hint';
            msg.textContent = 'No remembered trusted devices yet.';
            empty.appendChild(msg);
            trustedDevicesList.appendChild(empty);
            return;
        }

        list.forEach((dev) => {
            const row = document.createElement('div');
            row.className = 'trusted-device-row';

            const info = document.createElement('div');
            const title = document.createElement('strong');
            title.textContent = dev.label;
            const meta = document.createElement('div');
            meta.className = 'hint';
            meta.textContent = `${dev.fingerprint} • Trusted ${new Date(dev.trustedAt).toLocaleDateString()}`;
            info.appendChild(title);
            info.appendChild(meta);

            const revokeBtn = document.createElement('button');
            revokeBtn.type = 'button';
            revokeBtn.className = 'danger-btn';
            revokeBtn.textContent = 'Revoke';
            revokeBtn.addEventListener('click', () => revokeTrustedDevice(dev.fingerprint));

            row.appendChild(info);
            row.appendChild(revokeBtn);
            trustedDevicesList.appendChild(row);
        });
    }

    function updateSessionTrustUI() {
        if (!isSessionPaired()) {
            sessionTrustStatus.textContent = '';
            trustDeviceBtn.classList.add('hidden');
            return;
        }
        if (!currentPeerIdentity) {
            sessionTrustStatus.textContent = 'Verified by 6-digit SAS';
            trustDeviceBtn.classList.add('hidden');
            return;
        }
        const trusted = findTrustedDevice(currentPeerIdentity.fingerprint);
        if (trusted) {
            trusted.lastSeenAt = new Date().toISOString();
            const updated = loadTrustedDevices().map((d) =>
                d.fingerprint === trusted.fingerprint ? { ...d, lastSeenAt: trusted.lastSeenAt, label: currentPeerLabel } : d
            );
            saveTrustedDevices(updated);
            renderTrustedDevices();
            sessionTrustStatus.textContent = `Trusted device (${trusted.fingerprint})`;
            clearElement(trustDeviceBtn);
            trustDeviceBtn.appendChild(createSvgIcon(CHECK_ICON_PATHS, 'currentColor', 16));
            const trustedLabel = document.createElement('span');
            trustedLabel.textContent = 'Trusted';
            trustDeviceBtn.appendChild(trustedLabel);
            trustDeviceBtn.disabled = true;
            trustDeviceBtn.classList.remove('hidden');
        } else {
            sessionTrustStatus.textContent = `Device fingerprint: ${currentPeerIdentity.fingerprint}`;
            trustDeviceBtn.textContent = 'Trust This Device';
            trustDeviceBtn.disabled = false;
            trustDeviceBtn.classList.remove('hidden');
        }
    }

    async function revokeTrustedDevice(fingerprint) {
        const filtered = loadTrustedDevices().filter((d) => d.fingerprint !== fingerprint);
        saveTrustedDevices(filtered);
        renderTrustedDevices();
        updateSessionTrustUI();

        if (isSessionPaired() && currentPeerIdentity && currentPeerIdentity.fingerprint === fingerprint) {
            const ctrl = getActiveController();
            try {
                if (ctrl) {
                    const res = await ctrl.disconnect();
                    if (res && res.disconnectPacket && isConnected) {
                        try { await publishPacket(res.disconnectPacket); } catch (_e) {}
                    }
                }
            } catch (_e) {}
            await resetToWaiting('revoked');
            showNotification('Trusted device revoked and disconnected');
        } else {
            showNotification('Trusted device revoked');
        }
    }

    trustDeviceBtn.addEventListener('click', () => {
        if (!currentPeerIdentity) return;
        const list = loadTrustedDevices().filter((d) => d.fingerprint !== currentPeerIdentity.fingerprint);
        list.push({
            fingerprint: currentPeerIdentity.fingerprint,
            publicSpki: currentPeerIdentity.publicSpki,
            label: currentPeerLabel,
            trustedAt: new Date().toISOString(),
            lastSeenAt: new Date().toISOString()
        });
        saveTrustedDevices(list);
        renderTrustedDevices();
        updateSessionTrustUI();
        showNotification(`Remembered ${currentPeerLabel} as trusted`);
    });

    // Encrypted Local History Persistence (off by default)
    async function savePersistedHistory() {
        if (!persistHistoryEnabled || !historyPassphrase) return;
        try {
            const encrypted = await sec.encryptHistoryWithPassphrase(history, historyPassphrase);
            localStorage.setItem(HISTORY_STORAGE_KEY, encrypted);
        } catch (_err) {
            showNotification('Failed to encrypt saved history');
        }
    }

    function wipeSavedHistoryStorage() {
        try {
            localStorage.removeItem(HISTORY_STORAGE_KEY);
        } catch (_err) {}
        persistHistoryEnabled = false;
        historyPassphrase = null;
        persistHistoryToggle.checked = false;
        unlockHistoryBanner.classList.add('hidden');
        historyPassphraseBox.classList.add('hidden');
    }

    function openPassphrasePrompt(mode) {
        passphraseModalMode = mode;
        setInlineError(passphraseError, '');
        passphrasePromptLabel.textContent = mode === 'unlock'
            ? 'Enter passphrase to unlock saved encrypted history:'
            : 'Set a passphrase to encrypt locally saved history (min 4 chars):';
        historyPassphraseInput.value = '';
        historyPassphraseBox.classList.remove('hidden');
        historyPassphraseInput.focus();
    }

    function checkSavedEncryptedHistoryOnBoot() {
        try {
            if (localStorage.getItem(HISTORY_STORAGE_KEY)) {
                unlockHistoryBanner.classList.remove('hidden');
            }
        } catch (_err) {}
    }

    openUnlockHistoryBtn.addEventListener('click', () => {
        openPassphrasePrompt('unlock');
    });

    wipeSavedHistoryBtn.addEventListener('click', () => {
        wipeSavedHistoryStorage();
        showNotification('Saved encrypted history wiped');
    });

    persistHistoryToggle.addEventListener('change', () => {
        if (!persistHistoryToggle.checked) {
            wipeSavedHistoryStorage();
            showNotification('Local history persistence disabled and wiped');
            return;
        }
        openPassphrasePrompt('enable');
    });

    confirmPassphraseBtn.addEventListener('click', async () => {
        const pass = historyPassphraseInput.value;
        setInlineError(passphraseError, '');
        if (!pass || pass.length < 4) {
            const msg = 'Passphrase must be at least 4 characters';
            setInlineError(passphraseError, msg);
            showNotification(msg, 'error');
            historyPassphraseInput.focus();
            return;
        }
        confirmPassphraseBtn.disabled = true;
        confirmPassphraseBtn.setAttribute('aria-busy', 'true');
        confirmPassphraseBtn.textContent = passphraseModalMode === 'unlock' ? 'Unlocking...' : 'Encrypting...';
        try {
            if (passphraseModalMode === 'enable') {
                historyPassphrase = pass;
                persistHistoryEnabled = true;
                persistHistoryToggle.checked = true;
                historyPassphraseInput.value = '';
                historyPassphraseBox.classList.add('hidden');
                await savePersistedHistory();
                showNotification('Encrypted local history persistence enabled', 'success');
            } else if (passphraseModalMode === 'unlock') {
                try {
                    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
                    if (!raw) {
                        unlockHistoryBanner.classList.add('hidden');
                        historyPassphraseBox.classList.add('hidden');
                        return;
                    }
                    const unlocked = await sec.decryptHistoryWithPassphrase(raw, pass);
                    historyPassphrase = pass;
                    persistHistoryEnabled = true;
                    persistHistoryToggle.checked = true;
                    historyPassphraseInput.value = '';
                    historyPassphraseBox.classList.add('hidden');
                    unlockHistoryBanner.classList.add('hidden');
                    history = unlocked;
                    renderHistory();
                    showNotification(`Unlocked ${unlocked.length} encrypted history item(s)`, 'success');
                } catch (_err) {
                    const msg = 'Incorrect passphrase or corrupt encrypted history';
                    setInlineError(passphraseError, msg);
                    showNotification(msg, 'error');
                    historyPassphraseInput.focus();
                }
            }
        } finally {
            confirmPassphraseBtn.disabled = false;
            confirmPassphraseBtn.removeAttribute('aria-busy');
            confirmPassphraseBtn.textContent = 'Confirm';
        }
    });

    cancelPassphraseBtn.addEventListener('click', () => {
        historyPassphraseInput.value = '';
        setInlineError(passphraseError, '');
        historyPassphraseBox.classList.add('hidden');
        if (passphraseModalMode === 'enable' && !persistHistoryEnabled) {
            persistHistoryToggle.checked = false;
        }
        passphraseModalMode = null;
    });

    historyPassphraseInput.addEventListener('input', () => {
        setInlineError(passphraseError, '');
    });

    historyPassphraseInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            confirmPassphraseBtn.click();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            cancelPassphraseBtn.click();
        }
    });

    function stripUrlSecret() {
        if (window.location.hash || window.location.search) {
            try {
                window.history.replaceState({}, document.title, window.location.pathname);
            } catch (_err) {
                window.location.hash = '';
            }
        }
    }

    function consumeInitialUrlParams() {
        const search = window.location.search || '';
        if (search.includes('connect=')) {
            showNotification('Legacy ?connect= links are disabled. Use a secure #k= link or 256-bit code.');
            stripUrlSecret();
            return;
        }
        const hasShareFlag = new URLSearchParams(search).get('shared') === '1';
        if (window.location.hash && window.location.hash.includes('k=')) {
            try {
                const parsed = sec.parsePairingInput(window.location.hash);
                pendingAutoPairingCode = parsed.pairingCode;
                targetPeerIdInput.value = parsed.pairingCode;
            } catch (err) {
                showNotification(err.message || 'Invalid pairing link');
            } finally {
                stripUrlSecret();
            }
        } else if (hasShareFlag) {
            stripUrlSecret();
        }
        if (hasShareFlag) {
            consumePendingShare();
        }
    }

    async function registerServiceWorker() {
        if (desktopApi || !('serviceWorker' in navigator)) return;
        const isAllowedOrigin =
            window.location.protocol === 'https:' ||
            window.location.hostname === 'localhost' ||
            window.location.hostname === '127.0.0.1';
        if (!isAllowedOrigin) return;

        try {
            await navigator.serviceWorker.register('./sw.js', { scope: './' });
        } catch (_err) {
            // Non-fatal
        }
    }

    async function consumePendingShare() {
        if (!('serviceWorker' in navigator)) return;
        try {
            const reg = await navigator.serviceWorker.ready;
            const sw = reg.active || navigator.serviceWorker.controller;
            if (!sw) return;

            const item = await new Promise((resolve) => {
                const channel = new MessageChannel();
                const timer = setTimeout(() => resolve(null), 3000);
                channel.port1.onmessage = (ev) => {
                    clearTimeout(timer);
                    resolve(ev.data || null);
                };
                sw.postMessage({ type: 'consume-share' }, [channel.port2]);
            });

            if (!item) return;
            if (item.error) {
                showNotification(item.error);
                return;
            }
            if (item.type === 'text' || item.type === 'image') {
                pendingSharedItem = {
                    type: item.type,
                    data: item.data,
                    mimeType: item.mimeType || null
                };
                if (item.type === 'image') {
                    sharedBannerText.textContent = 'Shared image ready to send.';
                } else {
                    const snippet = item.data.length > 80 ? item.data.slice(0, 80) + '...' : item.data;
                    sharedBannerText.textContent = `Shared text ready: "${snippet}"`;
                }
                sharedBanner.classList.remove('hidden');
            }
        } catch (_err) {}
    }

    sendSharedBtn.addEventListener('click', async () => {
        if (!pendingSharedItem) return;
        if (syncPaused) {
            showNotification('Sync is paused. Resume sync to send.');
            return;
        }
        if (!isConnected || !partnerConnected || !isSessionPaired()) {
            showNotification('Pair with a device first, then tap Send Shared Item.');
            return;
        }
        if (await sendClipboardData(pendingSharedItem)) {
            if (pendingSharedItem.type === 'image') {
                lastImageVisualKey = await computeImageVisualKey(pendingSharedItem.data);
            }
            addToHistory(pendingSharedItem, 'sent');
            showNotification('Shared item encrypted and sent!');
            pendingSharedItem = null;
            sharedBanner.classList.add('hidden');
        }
    });

    discardSharedBtn.addEventListener('click', () => {
        pendingSharedItem = null;
        sharedBanner.classList.add('hidden');
    });

    function subscribeTopic(topic, force = false) {
        return new Promise((resolve, reject) => {
            if (!client || !isConnected) {
                reject(new Error('Not connected to broker'));
                return;
            }
            if (!force && activeSubscriptions.has(topic)) {
                resolve();
                return;
            }
            client.subscribe(topic, { qos: 1 }, (err) => {
                if (err) {
                    reject(err);
                    return;
                }
                activeSubscriptions.add(topic);
                resolve();
            });
        });
    }

    async function resubscribeAllTopics() {
        for (const topic of Array.from(activeSubscriptions)) {
            await subscribeTopic(topic, true);
        }
    }

    function unsubscribeTopic(topic) {
        if (!topic) return;
        if (client && client.connected && activeSubscriptions.has(topic)) {
            client.unsubscribe(topic);
        }
        activeSubscriptions.delete(topic);
    }

    function publishPacket(packet, timeoutMs = PUBLISH_TIMEOUT_MS) {
        return new Promise((resolve, reject) => {
            if (!packet || !client || !client.connected) {
                reject(new Error('Not connected to broker'));
                return;
            }
            let settled = false;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                reject(new Error('Publish timed out waiting for broker acknowledgment'));
            }, timeoutMs);

            client.publish(packet.topic, packet.envelopeJson, { qos: 1 }, (err) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (err) {
                    reject(new Error(`Publish failed: ${err.message || 'broker rejected message'}`));
                    return;
                }
                resolve();
            });
        });
    }

    function getActiveController() {
        return activeRole === 'guest' && guestController ? guestController : hostController;
    }

    function isSessionPaired() {
        const ctrl = getActiveController();
        return Boolean(ctrl && ctrl.getPhase() === 'paired');
    }

    async function computeImageVisualKey(dataUrl) {
        try {
            const img = new Image();
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = reject;
                img.src = dataUrl;
            });
            const canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 64;
            const ctx = canvas.getContext('2d');
            if (!ctx) return dataUrl;
            ctx.drawImage(img, 0, 0, 64, 64);
            const pixels = ctx.getImageData(0, 0, 64, 64).data;
            const digest = await window.crypto.subtle.digest('SHA-256', pixels);
            const hex = Array.from(new Uint8Array(digest))
                .map((b) => b.toString(16).padStart(2, '0'))
                .join('');
            return `${img.naturalWidth}x${img.naturalHeight}:${hex}`;
        } catch (_err) {
            return dataUrl;
        }
    }

    function renderHostPairingUI(pairingInfo) {
        myPeerIdEl.textContent = pairingInfo.pairingCode;
        currentPairingUrl = `${getPairingBaseUrl()}#k=${pairingInfo.pairingCode}`;

        clearElement(qrcodeContainer);
        qrcodeContainer.classList.remove('is-loading');
        qrcodeContainer.setAttribute('aria-busy', 'false');
        pairingLink.href = currentPairingUrl;
        pairingLink.textContent = currentPairingUrl;
        pairingLink.hidden = false;

        if (typeof QRCode !== 'undefined') {
            try {
                new QRCode(qrcodeContainer, {
                    text: currentPairingUrl,
                    width: 192,
                    height: 192,
                    colorDark: '#0f172a',
                    colorLight: '#ffffff',
                    correctLevel: QRCode.CorrectLevel.L
                });
            } catch (_err) {
                qrcodeContainer.textContent = 'QR unavailable. Copy the link below.';
            }
        } else {
            qrcodeContainer.textContent = 'QR library unavailable. Copy the link below.';
        }

        updateExpiryCountdown();
    }

    function updateExpiryCountdown() {
        if (activeRole !== 'host') return;
        const info = hostController.getPairingInfo();
        if (!info) {
            pairingExpiryEl.textContent = '';
            return;
        }
        const remainingMs = Math.max(0, info.expiresAt - Date.now());
        const totalSecs = Math.ceil(remainingMs / 1000);
        const mins = String(Math.floor(totalSecs / 60)).padStart(2, '0');
        const secs = String(totalSecs % 60).padStart(2, '0');
        pairingExpiryEl.textContent = `Expires in ${mins}:${secs}`;
    }

    function startExpiryTimer() {
        stopExpiryTimer();
        expiryInterval = setInterval(async () => {
            if (activeRole !== 'host' || hostController.getPhase() !== 'waiting') {
                return;
            }
            updateExpiryCountdown();
            if (hostController.isPairingExpired() && isConnected) {
                await rotateHostPairing('expired');
                showNotification('Pairing code expired and rotated');
            }
        }, 1000);
    }

    function stopExpiryTimer() {
        if (expiryInterval) {
            clearInterval(expiryInterval);
            expiryInterval = null;
        }
    }

    function clearHostPairingUI() {
        myPeerIdEl.textContent = 'Generating...';
        clearElement(qrcodeContainer);
        qrcodeContainer.classList.add('is-loading');
        qrcodeContainer.setAttribute('aria-busy', 'true');
        const loadingText = document.createElement('span');
        loadingText.className = 'hint';
        loadingText.textContent = 'Generating QR code...';
        qrcodeContainer.appendChild(loadingText);
        pairingLink.href = '#';
        pairingLink.textContent = 'Open pairing link';
        pairingLink.hidden = true;
        pairingExpiryEl.textContent = '';
        currentPairingUrl = '';
    }

    function clearPartnerLwt() {
        if (partnerLwtVerifier) {
            unsubscribeTopic(partnerLwtVerifier.lwtTopic);
            partnerLwtVerifier = null;
        }
        partnerLwtDropped = false;
    }

    function clearActiveFileTransfers() {
        if (activeOutboundTransfer) {
            activeOutboundTransfer.cancelled = true;
            activeOutboundTransfer = null;
        }
        inboundTransfers.clear();
        transferProgressBox.classList.add('hidden');
        transferProgressBar.value = 0;
    }

    async function rotateHostPairing(reason) {
        activeRole = 'host';
        guestController = null;
        partnerConnected = false;
        currentPeerIdentity = null;
        currentPeerLabel = 'Partner';
        stopHeartbeat();
        stopClipboardCheck();
        clearPartnerLwt();
        clearActiveFileTransfers();
        hideVerificationPanel();
        clearHostPairingUI();
        updateSessionTrustUI();

        const rotated = await hostController.rotatePairing(reason);
        if (rotated.oldPairingTopic) unsubscribeTopic(rotated.oldPairingTopic);
        if (rotated.oldSessionTopic) unsubscribeTopic(rotated.oldSessionTopic);

        if (isConnected) {
            await subscribeTopic(rotated.pairingTopic);
            updateStatus('Waiting for partner...', true);
        }
        renderHostPairingUI(hostController.getPairingInfo());
        startExpiryTimer();
    }

    function showVerificationPanel(sasCode, peerLabel) {
        currentPeerLabel = peerLabel || 'Partner';
        pairingContainer.classList.add('hidden');
        verificationPanel.classList.remove('hidden');
        verifyTrustedBadge.classList.add('hidden');
        verifyPeerLabel.textContent = currentPeerLabel;
        sasCodeEl.textContent = sasCode;
        verifyWaitStatus.textContent = '';
        confirmSasBtn.disabled = false;
        updateStatus('Verify 6-digit security code...', true);
    }

    function hideVerificationPanel() {
        verificationPanel.classList.add('hidden');
        pairingContainer.classList.remove('hidden');
        verifyTrustedBadge.classList.add('hidden');
        sasCodeEl.textContent = '------';
        verifyWaitStatus.textContent = '';
        confirmSasBtn.disabled = false;
    }

    async function sendLwtRegistration() {
        if (!myLwtRecord || !isConnected || !isSessionPaired()) return;
        try {
            const ctrl = getActiveController();
            const lwtPkt = await ctrl.sendSessionMessage({
                v: sec.PROTOCOL_VERSION,
                type: 'lwt_register',
                lwtTopic: myLwtRecord.lwtTopic,
                lwtSid: myLwtRecord.lwtSid,
                lwtSenderId: myLwtRecord.lwtSenderId,
                lwtKeyB64: myLwtRecord.lwtKeyB64
            });
            await publishPacket(lwtPkt);
        } catch (_err) {}
    }

    async function sendSessionHeartbeat() {
        if (!isConnected || !isSessionPaired()) return;
        const ctrl = getActiveController();
        const pkt = await ctrl.sendSessionMessage({ v: sec.PROTOCOL_VERSION, type: 'heartbeat' });
        await publishPacket(pkt);
    }

    async function enterPairedSession(result) {
        if (result.oldPairingTopic) {
            unsubscribeTopic(result.oldPairingTopic);
        }
        stopExpiryTimer();
        clearHostPairingUI();
        hideVerificationPanel();
        connectionPanel.classList.add('hidden');
        clipboardPanel.classList.remove('hidden');

        currentPeerIdentity = result.peerIdentity || null;
        currentPeerLabel = result.peerLabel || currentPeerLabel;
        partnerConnected = true;
        partnerLwtDropped = false;
        syncPaused = false;
        autoSendEnabled = false;
        autoSendToggle.checked = false;
        updatePauseUI();
        updateSessionTrustUI();
        renderHistory();
        lastHeartbeat = Date.now();
        targetPeerIdInput.value = '';
        updateStatus('Connected & E2EE Verified', true, 'connected');
        startHeartbeat();
        await sendLwtRegistration();
        showNotification('Verified and encrypted session active');
    }

    function updatePauseUI() {
        pauseSyncBtn.setAttribute('aria-pressed', String(syncPaused));
        if (syncPaused) {
            pauseSyncBtn.textContent = 'Resume Sync';
            pauseSyncBtn.classList.add('btn-paused');
            syncBtn.disabled = true;
            sendFileBtn.disabled = true;
            quickSendBtn.disabled = true;
            if (partnerConnected) {
                updateStatus('Sync Paused (E2EE Active)', true, 'paused');
            }
        } else {
            pauseSyncBtn.textContent = 'Pause Sync';
            pauseSyncBtn.classList.remove('btn-paused');
            syncBtn.disabled = false;
            sendFileBtn.disabled = false;
            quickSendBtn.disabled = false;
            if (partnerConnected) {
                updateStatus('Connected & E2EE Verified', true, 'connected');
            }
        }
        if (desktopApi && desktopApi.setPausedState) {
            desktopApi.setPausedState(syncPaused);
        }
    }

    function restorePartnerConnectedState() {
        const wasDisconnected = !partnerConnected;
        partnerConnected = true;
        lastHeartbeat = Date.now();
        if (partnerLwtDropped && partnerLwtVerifier) {
            partnerLwtVerifier.resetAfterPartnerReconnect();
            partnerLwtDropped = false;
        }
        if (wasDisconnected) {
            updatePauseUI();
            if (autoSendEnabled && !syncPaused) {
                startClipboardCheck();
            }
            showNotification('Partner reconnected');
        }
    }

    async function handleIncomingFileMessage(msg) {
        if (msg.type === 'file_start') {
            if (inboundTransfers.size >= 2) {
                showNotification('Too many concurrent file transfers');
                return;
            }
            inboundTransfers.set(msg.transferId, {
                fileName: msg.fileName,
                mimeType: msg.mimeType,
                totalBytes: msg.totalBytes,
                totalChunks: msg.totalChunks,
                sha256Hex: msg.sha256Hex,
                chunks: new Array(msg.totalChunks),
                receivedCount: 0,
                receivedBytes: 0
            });
            transferProgressBox.classList.remove('hidden');
            transferLabel.textContent = `Receiving ${msg.fileName} (0%)...`;
            transferProgressBar.value = 0;
            return;
        }

        if (msg.type === 'file_cancel') {
            if (inboundTransfers.delete(msg.transferId)) {
                if (inboundTransfers.size === 0 && !activeOutboundTransfer) {
                    transferProgressBox.classList.add('hidden');
                }
                showNotification('Partner cancelled file transfer');
            }
            return;
        }

        if (msg.type === 'file_chunk') {
            const transfer = inboundTransfers.get(msg.transferId);
            if (!transfer) return;
            if (msg.chunkIndex >= transfer.totalChunks || transfer.chunks[msg.chunkIndex]) {
                return;
            }
            const chunkBytes = sec.base64ToBytes(msg.dataB64);
            if (transfer.receivedBytes + chunkBytes.length > transfer.totalBytes) {
                inboundTransfers.delete(msg.transferId);
                transferProgressBox.classList.add('hidden');
                showNotification('File transfer aborted: size mismatch');
                return;
            }
            transfer.chunks[msg.chunkIndex] = chunkBytes;
            transfer.receivedCount += 1;
            transfer.receivedBytes += chunkBytes.length;

            const pct = Math.round((transfer.receivedCount / transfer.totalChunks) * 100);
            transferLabel.textContent = `Receiving ${transfer.fileName} (${pct}%)...`;
            transferProgressBar.value = pct;

            if (transfer.receivedCount === transfer.totalChunks) {
                inboundTransfers.delete(msg.transferId);
                if (!activeOutboundTransfer && inboundTransfers.size === 0) {
                    transferProgressBox.classList.add('hidden');
                }
                try {
                    const combined = await sec.assembleAndVerifyFile({
                        expectedBytes: transfer.totalBytes,
                        expectedSha256Hex: transfer.sha256Hex,
                        chunks: transfer.chunks
                    });
                    const blob = new Blob([combined], { type: transfer.mimeType });
                    const objectUrl = URL.createObjectURL(blob);
                    addToHistory({
                        type: 'file',
                        data: transfer.fileName,
                        fileName: transfer.fileName,
                        mimeType: transfer.mimeType,
                        totalBytes: transfer.totalBytes,
                        objectUrl
                    }, 'received');
                    showNotification(`Received file: ${transfer.fileName}`);
                } catch (err) {
                    showNotification(err.message || 'File verification failed');
                }
            }
        }
    }

    async function handleControlAndSessionEvent(result) {
        if (!result || !result.event) return;

        switch (result.event) {
            case 'challenge_sent': {
                await subscribeTopic(result.sessionTopic);
                await publishPacket(result.challengePacket);
                updateStatus('Partner challenged, completing verification...', true);
                break;
            }
            case 'awaiting_confirm': {
                if (result.revealPacket) {
                    await subscribeTopic(result.sessionTopic);
                    confirmSasBtn.disabled = true;
                    showVerificationPanel(result.sasCode, result.peerLabel);
                    verifyWaitStatus.textContent = 'Sending verification proof...';
                    await publishPacket(result.revealPacket);
                    verifyWaitStatus.textContent = '';
                    confirmSasBtn.disabled = false;
                } else {
                    await subscribeTopic(result.sessionTopic);
                    showVerificationPanel(result.sasCode, result.peerLabel);
                }
                break;
            }
            case 'remote_confirmed': {
                verifyWaitStatus.textContent = 'Partner confirmed! Click Confirm Code Matches if your code matches.';
                break;
            }
            case 'paired': {
                await enterPairedSession(result);
                break;
            }
            case 'third_device_rejected': {
                if (result.rejectPacket) {
                    await publishPacket(result.rejectPacket);
                }
                showNotification('Blocked extra device attempt (2-device limit)');
                break;
            }
            case 'pairing_expired': {
                if (result.rejectPacket) {
                    try { await publishPacket(result.rejectPacket); } catch (_e) {}
                }
                if (result.rotated) {
                    if (result.rotated.oldPairingTopic) unsubscribeTopic(result.rotated.oldPairingTopic);
                    await subscribeTopic(result.rotated.pairingTopic);
                    renderHostPairingUI(hostController.getPairingInfo());
                }
                showNotification('Pairing code expired; rotated to a new code');
                break;
            }
            case 'commit_mismatch':
            case 'mismatch': {
                if (result.rejectPacket) {
                    try { await publishPacket(result.rejectPacket); } catch (_e) {}
                }
                showNotification('Security verification failed! Possible tampering; rotated pairing code.');
                if (activeRole === 'host') {
                    await rotateHostPairing('mismatch');
                } else {
                    await resetGuestToHost();
                }
                break;
            }
            case 'rejected': {
                showNotification(`Pairing rejected (${result.reason || 'rejected'})`);
                if (activeRole === 'host') {
                    await rotateHostPairing('rejected');
                } else {
                    await resetGuestToHost();
                }
                break;
            }
            case 'partner_disconnected': {
                showNotification('Partner disconnected');
                await resetToWaiting('partner_disconnected');
                break;
            }
            case 'session_message': {
                const msg = result.message;
                if (msg.type === 'lwt_register') {
                    clearPartnerLwt();
                    partnerLwtVerifier = await sec.createLwtVerifier(msg);
                    await subscribeTopic(partnerLwtVerifier.lwtTopic, true);
                    restorePartnerConnectedState();
                    return;
                }
                if (msg.type === 'pong' || msg.type === 'heartbeat') {
                    restorePartnerConnectedState();
                    return;
                }
                if (msg.type === 'file_start' || msg.type === 'file_chunk' || msg.type === 'file_cancel') {
                    restorePartnerConnectedState();
                    await handleIncomingFileMessage(msg);
                    return;
                }
                if (msg.type === 'text' || msg.type === 'image' || msg.type === 'file') {
                    restorePartnerConnectedState();
                    const content = {
                        type: msg.type,
                        data: msg.payload,
                        mimeType: msg.mimeType || null
                    };
                    lastClipboardContent = content.data;
                    if (content.type === 'image') {
                        lastImageVisualKey = await computeImageVisualKey(content.data);
                    }
                    addToHistory(content, 'received');
                    if (syncPaused) {
                        showNotification(`Received encrypted ${content.type} (sync paused — click Copy in history)`);
                    } else {
                        await writeToClipboard(content);
                    }
                }
                break;
            }
            default:
                break;
        }
    }

    async function resetGuestToHost() {
        if (guestController) {
            unsubscribeTopic(guestController.getPairingTopic());
            unsubscribeTopic(guestController.getSessionTopic());
        }
        clearPartnerLwt();
        clearActiveFileTransfers();
        await rotateHostPairing('guest_reset');
    }

    async function resetToWaiting(reason) {
        stopHeartbeat();
        stopClipboardCheck();
        clearPartnerLwt();
        clearActiveFileTransfers();
        partnerConnected = false;
        currentPeerIdentity = null;
        syncPaused = false;
        autoSendEnabled = false;
        autoSendToggle.checked = false;
        updatePauseUI();
        updateSessionTrustUI();

        connectionPanel.classList.remove('hidden');
        clipboardPanel.classList.add('hidden');
        stripUrlSecret();

        if (guestController) {
            unsubscribeTopic(guestController.getPairingTopic());
            unsubscribeTopic(guestController.getSessionTopic());
        }
        await rotateHostPairing(reason);
    }

    async function connectMqttClient(brokerUrl) {
        if (client) {
            try { client.end(true); } catch (_e) {}
            client = null;
        }
        isConnected = false;
        activeSubscriptions.clear();
        activeBrokerUrl = brokerUrl;
        brokerUrlInput.value = activeBrokerUrl;
        updateStatus(`Connecting to ${new URL(activeBrokerUrl).hostname}...`, false);

        myLwtRecord = await sec.createLwtRecord();
        client = mqtt.connect(activeBrokerUrl, {
            clientId: myClientId,
            clean: true,
            timerVariant: 'native',
            connectTimeout: 10000,
            reconnectPeriod: 3000,
            keepalive: 60,
            will: {
                topic: myLwtRecord.lwtTopic,
                payload: myLwtRecord.willEnvelopeJson,
                qos: 1,
                retain: false
            }
        });

        client.on('connect', async () => {
            isConnected = true;
            try {
                if (activeRole === 'host' && hostController.getPhase() === 'idle') {
                    await rotateHostPairing('init');
                } else {
                    await resubscribeAllTopics();
                    if (isSessionPaired()) {
                        if (partnerConnected) {
                            updatePauseUI();
                        } else {
                            updateStatus('Reconnected — checking partner status...', true);
                        }
                        startHeartbeat();
                        if (autoSendEnabled && !syncPaused) {
                            startClipboardCheck();
                        }
                        await sendSessionHeartbeat();
                        await sendLwtRegistration();
                    } else if (activeRole === 'host' && hostController.getPhase() === 'waiting') {
                        updateStatus('Waiting for partner...', true);
                    } else if (getActiveController().getPhase() === 'awaiting_confirm') {
                        updateStatus('Verify 6-digit security code...', true);
                    }
                }
                if (pendingAutoPairingCode) {
                    const code = pendingAutoPairingCode;
                    pendingAutoPairingCode = null;
                    await startGuestPairing(code);
                }
            } catch (_err) {
                updateStatus('Error connecting to room', false);
            }
        });

        client.on('message', async (topic, message) => {
            try {
                const raw = typeof message === 'string' ? message : new TextDecoder().decode(message);
                if (partnerLwtVerifier && topic === partnerLwtVerifier.lwtTopic) {
                    await partnerLwtVerifier.verifyOfflineEnvelope(raw);
                    if (isSessionPaired()) {
                        partnerConnected = false;
                        partnerLwtDropped = true;
                        stopClipboardCheck();
                        updateStatus('Partner connection lost (waiting for reconnect...)', true);
                        showNotification('Partner connection lost — waiting for reconnect');
                    }
                    return;
                }

                const ctrl = getActiveController();
                const result = await ctrl.handleMessage(topic, raw);
                await handleControlAndSessionEvent(result);
            } catch (_err) {
                // Intentionally ignore invalid/spoofed/replayed frames
            }
        });

        client.on('error', () => {
            isConnected = false;
            updateStatus('Connection Error - Retrying...', false);
        });

        client.on('offline', () => {
            isConnected = false;
            updateStatus('Offline - Reconnecting...', false);
            stopHeartbeat();
            stopClipboardCheck();
        });

        client.on('reconnect', () => {
            updateStatus('Reconnecting...', false);
        });
    }

    async function initDesktopControls() {
        if (!desktopApi) return;
        desktopSettingsCard.classList.remove('hidden');
        try {
            const settings = await desktopApi.getDesktopSettings();
            autoLaunchToggle.checked = Boolean(settings.openAtLogin);
            autoLaunchToggle.disabled = !settings.autoLaunchSupported;
            desktopShortcutsInfo.textContent =
                `Shortcuts: ${settings.sendShortcut} (Send Clipboard), ${settings.showShortcut} (Show Window). Closing minimizes to tray.`;
        } catch (_err) {}

        autoLaunchToggle.addEventListener('change', async () => {
            try {
                const updated = await desktopApi.setAutoLaunch(autoLaunchToggle.checked);
                autoLaunchToggle.checked = Boolean(updated.openAtLogin);
                showNotification(updated.openAtLogin ? 'Launch at startup enabled' : 'Launch at startup disabled');
            } catch (_err) {
                showNotification('Could not update startup setting');
            }
        });

        if (desktopApi.onDesktopAction) {
            desktopApi.onDesktopAction(async (action) => {
                if (action === 'send-clipboard') {
                    syncBtn.click();
                } else if (action === 'toggle-pause') {
                    pauseSyncBtn.click();
                } else if (action === 'settings-updated') {
                    try {
                        const s = await desktopApi.getDesktopSettings();
                        autoLaunchToggle.checked = Boolean(s.openAtLogin);
                    } catch (_e) {}
                }
            });
        }
    }

    async function initNetwork() {
        initTheme();
        if (desktopApi && downloadAppBtn) {
            downloadAppBtn.classList.add('hidden');
        }
        if (syncHintText) {
            syncHintText.textContent = desktopApi
                ? 'Desktop app supports background clipboard sync when Auto-send is enabled, global shortcuts, and system tray.'
                : 'Browsers restrict background clipboard access (especially on mobile). Tap "Send Clipboard" or paste above to send, and tap "Copy" on received items.';
        }
        registerServiceWorker();
        consumeInitialUrlParams();
        renderTrustedDevices();
        checkSavedEncryptedHistoryOnBoot();
        brokerUrlInput.value = activeBrokerUrl;

        try {
            identityKeyPair = await loadOrCreateIdentityKeyPair();
            hostController = sec.createHostController({
                deviceLabel: getDeviceLabel(),
                identityKeyPair
            });
            await initDesktopControls();
            await connectMqttClient(activeBrokerUrl);
        } catch (_err) {
            updateStatus('Security initialization failed', false, 'error');
        }
    }

    brokerUrlInput.addEventListener('input', () => {
        setInlineError(brokerError, '');
    });

    brokerUrlInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            saveBrokerBtn.click();
        }
    });

    saveBrokerBtn.addEventListener('click', async () => {
        setInlineError(brokerError, '');
        let validated;
        try {
            validated = sec.validateBrokerUrl(brokerUrlInput.value);
        } catch (err) {
            setInlineError(brokerError, err.message);
            showNotification(err.message, 'error');
            brokerUrlInput.focus();
            return;
        }
        try {
            localStorage.setItem(BROKER_STORAGE_KEY, validated);
        } catch (_err) {}
        hostController = sec.createHostController({
            deviceLabel: getDeviceLabel(),
            identityKeyPair
        });
        await connectMqttClient(validated);
        showNotification('Broker updated and reconnecting', 'info');
    });

    resetBrokerBtn.addEventListener('click', async () => {
        setInlineError(brokerError, '');
        try {
            localStorage.removeItem(BROKER_STORAGE_KEY);
        } catch (_err) {}
        hostController = sec.createHostController({
            deviceLabel: getDeviceLabel(),
            identityKeyPair
        });
        await connectMqttClient(DEFAULT_BROKER_URL);
        showNotification('Reset to default broker', 'info');
    });

    function setConnectingState(isConnecting) {
        connectBtn.disabled = isConnecting;
        if (isConnecting) {
            connectBtn.setAttribute('aria-busy', 'true');
            connectBtn.textContent = 'Connecting...';
        } else {
            connectBtn.removeAttribute('aria-busy');
            connectBtn.textContent = 'Connect';
        }
    }

    targetPeerIdInput.addEventListener('input', () => {
        setInlineError(connectError, '');
    });

    targetPeerIdInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            connectBtn.click();
        }
    });

    async function startGuestPairing(rawInput) {
        setInlineError(connectError, '');
        let parsed;
        try {
            parsed = sec.parsePairingInput(rawInput);
        } catch (err) {
            setInlineError(connectError, err.message);
            showNotification(err.message, 'error');
            targetPeerIdInput.focus();
            return;
        }

        const currentHostInfo = hostController.getPairingInfo();
        if (currentHostInfo && parsed.pairingCode === currentHostInfo.pairingCode) {
            const msg = 'Cannot connect to your own device';
            setInlineError(connectError, msg);
            showNotification(msg, 'error');
            targetPeerIdInput.focus();
            return;
        }

        if (!isConnected) {
            const msg = 'Not connected to relay yet. Please wait...';
            setInlineError(connectError, msg);
            showNotification(msg, 'warning');
            return;
        }

        setConnectingState(true);
        try {
            updateStatus('Starting E2EE handshake...', false, 'connecting');
            stopExpiryTimer();
            if (currentHostInfo) {
                unsubscribeTopic(currentHostInfo.pairingTopic);
            }

            activeRole = 'guest';
            guestController = await sec.createGuestController({
                pairingInput: parsed.pairingCode,
                deviceLabel: getDeviceLabel(),
                identityKeyPair
            });

            await subscribeTopic(guestController.getPairingTopic());
            const helloPacket = await guestController.startHandshake();
            await publishPacket(helloPacket);
            updateStatus('Waiting for host verification...', true, 'connected');
        } catch (_err) {
            const msg = 'Failed to initiate secure pairing';
            setInlineError(connectError, msg);
            showNotification(msg, 'error');
            await resetGuestToHost();
        } finally {
            setConnectingState(false);
        }
    }

    // QR Scanner (native BarcodeDetector with jsQR fallback + image upload)
    async function decodeQrFromImageSource(source, width, height, nativeDetector) {
        if (nativeDetector) {
            try {
                const codes = await nativeDetector.detect(source);
                if (codes.length && codes[0].rawValue) {
                    return codes[0].rawValue;
                }
            } catch (_err) {}
        }
        if (typeof window.jsQR === 'function' && width > 0 && height > 0) {
            if (!scannerCanvas) {
                scannerCanvas = document.createElement('canvas');
            }
            const maxDim = 960;
            const scale = Math.min(1, maxDim / Math.max(width, height));
            const w = Math.max(1, Math.round(width * scale));
            const h = Math.max(1, Math.round(height * scale));
            scannerCanvas.width = w;
            scannerCanvas.height = h;
            const ctx = scannerCanvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
                ctx.drawImage(source, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const decoded = window.jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
                if (decoded && decoded.data) {
                    return decoded.data;
                }
            }
        }
        return null;
    }

    async function handleDecodedQrText(scanned) {
        try {
            const parsed = sec.parsePairingInput(scanned);
            targetPeerIdInput.value = parsed.pairingCode;
            stopScanner();
            await startGuestPairing(parsed.pairingCode);
            return true;
        } catch (_e) {
            scannerHint.textContent = 'That QR code is not a valid Clipbridge pairing link.';
            return false;
        }
    }

    async function startScanner() {
        const hasNative = 'BarcodeDetector' in window;
        const hasFallback = typeof window.jsQR === 'function';
        scannerPanel.classList.remove('hidden');
        scanBtn.setAttribute('aria-expanded', 'true');
        if (!hasNative && !hasFallback) {
            scannerHint.textContent = 'QR scanning is unavailable here. Paste the #k= link or pairing code.';
            return;
        }
        scannerHint.textContent = 'Starting camera...';
        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            scannerVideo.srcObject = cameraStream;
            scannerHint.textContent = hasNative
                ? 'Point your camera at the other device\'s QR code.'
                : 'Point your camera at the QR code (using compatibility scanner), or choose Scan QR Image.';
            await scannerVideo.play();
            const nativeDetector = hasNative ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
            const scan = async () => {
                if (!cameraStream) return;
                if (scannerVideo.readyState >= 2 && scannerVideo.videoWidth > 0) {
                    const rawValue = await decodeQrFromImageSource(
                        scannerVideo,
                        scannerVideo.videoWidth,
                        scannerVideo.videoHeight,
                        nativeDetector
                    );
                    if (rawValue && await handleDecodedQrText(rawValue)) {
                        return;
                    }
                }
                scanFrame = requestAnimationFrame(scan);
            };
            scanFrame = requestAnimationFrame(scan);
        } catch (_err) {
            scannerHint.textContent = 'Could not open camera. Use Scan QR Image or paste the #k= pairing link.';
        }
    }

    if (qrImageBtn && qrImageInput) {
        qrImageBtn.addEventListener('click', () => {
            qrImageInput.click();
        });
    }

    if (qrImageInput) {
        qrImageInput.addEventListener('change', async (ev) => {
            const file = ev.target.files && ev.target.files[0];
            qrImageInput.value = '';
            if (!file) return;
            const objectUrl = URL.createObjectURL(file);
            try {
                const img = new Image();
                await new Promise((resolve, reject) => {
                    img.onload = resolve;
                    img.onerror = reject;
                    img.src = objectUrl;
                });
                const nativeDetector = 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
                const rawValue = await decodeQrFromImageSource(img, img.naturalWidth, img.naturalHeight, nativeDetector);
                if (!rawValue) {
                    scannerHint.textContent = 'No QR code found in that image.';
                    return;
                }
                await handleDecodedQrText(rawValue);
            } catch (_err) {
                scannerHint.textContent = 'Could not read QR code from that image.';
            } finally {
                URL.revokeObjectURL(objectUrl);
            }
        });
    }

    function stopScanner() {
        if (scanFrame) cancelAnimationFrame(scanFrame);
        scanFrame = null;
        if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
        cameraStream = null;
        scannerVideo.srcObject = null;
        scannerPanel.classList.add('hidden');
        scanBtn.setAttribute('aria-expanded', 'false');
    }

    scanBtn.addEventListener('click', startScanner);
    stopScanBtn.addEventListener('click', stopScanner);
    window.addEventListener('pagehide', stopScanner);

    connectBtn.addEventListener('click', () => {
        startGuestPairing(targetPeerIdInput.value);
    });

    rotateCodeBtn.addEventListener('click', async () => {
        if (activeRole === 'host' && hostController.getPhase() === 'waiting') {
            await rotateHostPairing('manual');
            showNotification('Generated new 256-bit pairing code');
        }
    });

    copyIdBtn.addEventListener('click', () => {
        const info = hostController.getPairingInfo();
        if (!info) return;
        navigator.clipboard.writeText(info.pairingCode).then(() => {
            flashCopyFeedback(copyIdBtn);
        }).catch(() => {
            showNotification('Clipboard write permission denied');
        });
    });

    copyLinkBtn.addEventListener('click', () => {
        if (!currentPairingUrl) return;
        navigator.clipboard.writeText(currentPairingUrl).then(() => {
            showNotification('Pairing link copied');
        }).catch(() => {
            showNotification('Clipboard write permission denied');
        });
    });

    confirmSasBtn.addEventListener('click', async () => {
        const ctrl = getActiveController();
        if (!ctrl) return;
        confirmSasBtn.disabled = true;
        verifyWaitStatus.textContent = 'Confirming...';
        try {
            const res = await ctrl.confirmSasMatch();
            if (res.confirmPacket) {
                await publishPacket(res.confirmPacket);
            }
            if (res.event === 'paired') {
                await enterPairedSession(res);
            } else {
                verifyWaitStatus.textContent = 'Waiting for partner to confirm the code matches...';
            }
        } catch (err) {
            showNotification(err.message || 'Failed to publish verification confirmation');
            confirmSasBtn.disabled = false;
            verifyWaitStatus.textContent = '';
        }
    });

    rejectSasBtn.addEventListener('click', async () => {
        const ctrl = getActiveController();
        if (!ctrl) return;
        try {
            const res = await ctrl.rejectPairing('rejected');
            if (res.rejectPacket) {
                try { await publishPacket(res.rejectPacket); } catch (_e) {}
            }
        } catch (_e) {}
        showNotification('Pairing rejected; code rotated');
        if (activeRole === 'host') {
            await rotateHostPairing('rejected');
        } else {
            await resetGuestToHost();
        }
    });

    function inferStatusKind(message, connectedState, explicitKind) {
        if (explicitKind) return explicitKind;
        const lower = String(message || '').toLowerCase();
        if (lower.includes('error') || lower.includes('failed') || lower.includes('lost') || (!connectedState && lower.includes('offline'))) {
            return 'error';
        }
        if (lower.includes('paused') || lower.includes('disconnected')) {
            return 'paused';
        }
        if (!connectedState || lower.includes('initializing') || lower.includes('connecting') || lower.includes('reconnecting') || lower.includes('starting') || lower.includes('checking')) {
            return 'connecting';
        }
        return 'connected';
    }

    function updateStatus(message, connectedState, explicitKind = '') {
        statusText.textContent = message;
        const kind = inferStatusKind(message, connectedState, explicitKind);
        statusDot.className = 'status-dot';
        if (connectedState) {
            statusDot.classList.add('connected');
        }
        statusDot.classList.add(`is-${kind}`);
        if (statusIndicator) {
            statusIndicator.className = `status-indicator is-${kind}`;
        }
    }

    disconnectBtn.addEventListener('click', async () => {
        const ctrl = getActiveController();
        try {
            if (ctrl) {
                const res = await ctrl.disconnect();
                if (res && res.disconnectPacket && isConnected) {
                    try { await publishPacket(res.disconnectPacket); } catch (_e) {}
                }
            }
        } catch (_e) {}
        await resetToWaiting('disconnect');
        showNotification('Disconnected');
    });

    function startHeartbeat() {
        stopHeartbeat();
        heartbeatInterval = setInterval(async () => {
            if (!isConnected || !isSessionPaired()) return;
            if (partnerConnected && Date.now() - lastHeartbeat > HEARTBEAT_TIMEOUT_MS) {
                partnerConnected = false;
                stopClipboardCheck();
                updateStatus('Partner Disconnected (waiting for return...)', true);
                showNotification('Partner heartbeat timed out');
                return;
            }
            try {
                await sendSessionHeartbeat();
            } catch (_err) {}
        }, HEARTBEAT_INTERVAL_MS);
    }

    function stopHeartbeat() {
        if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
            heartbeatInterval = null;
        }
    }

    function inferNotificationLevel(message, level) {
        if (level && level !== 'auto') return level;
        const lower = String(message || '').toLowerCase();
        if (
            lower.includes('paused') ||
            lower.includes('lost') ||
            lower.includes('rejected') ||
            lower.includes('revoked') ||
            lower.includes('expired') ||
            lower.includes('cancelled') ||
            lower.includes('unfocused')
        ) {
            return 'warning';
        }
        if (
            lower.includes('failed') ||
            lower.includes('error') ||
            lower.includes('denied') ||
            lower.includes('timed out') ||
            lower.includes('too large') ||
            lower.includes('exceeds') ||
            lower.includes('invalid') ||
            lower.includes('incorrect') ||
            lower.includes('cannot') ||
            lower.includes('blocked') ||
            lower.includes('tampering') ||
            lower.includes('corrupt')
        ) {
            return 'error';
        }
        if (
            lower.includes('sent!') ||
            lower.includes('copied') ||
            lower.includes('active') ||
            lower.includes('installed') ||
            lower.includes('remembered') ||
            lower.includes('unlocked') ||
            lower.includes('reconnected') ||
            lower.includes('enabled') ||
            lower.includes('downloaded!')
        ) {
            return 'success';
        }
        return 'info';
    }

    function showNotification(message, level = 'auto') {
        const kind = inferNotificationLevel(message, level);
        const notification = document.createElement('div');
        notification.className = `notification notification--${kind}`;
        notification.setAttribute('role', kind === 'error' ? 'alert' : 'status');

        const iconPaths = kind === 'error'
            ? ALERT_CIRCLE_ICON_PATHS
            : kind === 'warning'
                ? ALERT_CIRCLE_ICON_PATHS
                : kind === 'success'
                    ? CHECK_CIRCLE_ICON_PATHS
                    : INFO_ICON_PATHS;
        const icon = createSvgIcon(iconPaths, 'currentColor', 16);
        icon.classList.add('notification-icon');

        const textSpan = document.createElement('span');
        textSpan.textContent = message;

        notification.appendChild(icon);
        notification.appendChild(textSpan);
        const host = toastRegion || document.body;
        if (toastRegion) {
            while (toastRegion.children.length >= 3) {
                toastRegion.firstElementChild.remove();
            }
        }
        host.appendChild(notification);

        setTimeout(() => {
            notification.classList.add('fade-out');
            setTimeout(() => notification.remove(), 220);
        }, 3000);
    }

    // Download App Modal (accessible focus management & Escape handling)
    const downloadAppBtn = document.getElementById('downloadAppBtn');
    const downloadModal = document.getElementById('downloadModal');
    const closeModal = document.getElementById('closeModal');
    let modalReturnFocusEl = null;

    function getModalFocusableElements() {
        return Array.from(
            downloadModal.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])')
        );
    }

    function openDownloadModal() {
        modalReturnFocusEl = document.activeElement;
        downloadModal.classList.remove('hidden');
        closeModal.focus();
    }

    function closeDownloadModal() {
        if (downloadModal.classList.contains('hidden')) return;
        downloadModal.classList.add('hidden');
        if (modalReturnFocusEl && typeof modalReturnFocusEl.focus === 'function') {
            modalReturnFocusEl.focus();
        }
        modalReturnFocusEl = null;
    }

    downloadAppBtn.addEventListener('click', openDownloadModal);
    closeModal.addEventListener('click', closeDownloadModal);

    downloadModal.addEventListener('click', (e) => {
        if (e.target === downloadModal) {
            closeDownloadModal();
        }
    });

    downloadModal.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            closeDownloadModal();
            return;
        }
        if (e.key === 'Tab') {
            const focusables = getModalFocusableElements();
            if (focusables.length === 0) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        }
    });

    // PWA Install
    let deferredPrompt;
    const installAppBtn = document.getElementById('installAppBtn');

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        installAppBtn.classList.remove('hidden');
    });

    installAppBtn.addEventListener('click', async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                installAppBtn.classList.add('hidden');
                showNotification('App installed successfully!');
            } else {
                showNotification('App installation cancelled');
            }
            deferredPrompt = null;
        }
    });

    window.addEventListener('appinstalled', () => {
        installAppBtn.classList.add('hidden');
        showNotification('App installed successfully!');
    });

    // Pause & Opt-in Auto-Send
    pauseSyncBtn.addEventListener('click', () => {
        syncPaused = !syncPaused;
        updatePauseUI();
        if (syncPaused) {
            stopClipboardCheck();
            showNotification('Sync paused');
        } else {
            if (autoSendEnabled && isSessionPaired()) {
                startClipboardCheck();
            }
            showNotification('Sync resumed');
        }
    });

    autoSendToggle.addEventListener('change', () => {
        autoSendEnabled = autoSendToggle.checked;
        if (autoSendEnabled && !syncPaused && isSessionPaired()) {
            startClipboardCheck();
            showNotification('Auto-send enabled');
        } else {
            stopClipboardCheck();
            showNotification('Auto-send disabled');
        }
    });

    // Electron preload clipboard watcher
    if (desktopApi && desktopApi.onClipboardChanged) {
        desktopApi.onClipboardChanged(async (payload) => {
            if (!autoSendEnabled || syncPaused || !isConnected || !partnerConnected || !isSessionPaired()) {
                return;
            }
            if (payload.type === 'image_oversized') {
                const errKey = `oversized:${payload.sizeBytes}`;
                if (errKey !== lastAutoSendErrorKey) {
                    lastAutoSendErrorKey = errKey;
                    showNotification(
                        `Image is too large (${Math.ceil(payload.sizeBytes / 1024)} KB; max ~270 KB raw so encrypted payload stays under 500 KB)`
                    );
                }
                return;
            }
            if (payload.type === 'text') {
                if (payload.data === lastClipboardContent) return;
                lastAutoSendErrorKey = '';
                if (await sendClipboardData({ type: 'text', data: payload.data })) {
                    lastClipboardContent = payload.data;
                    addToHistory({ type: 'text', data: payload.data, mimeType: null }, 'sent');
                }
                return;
            }
            if (payload.type === 'image') {
                const imgKey = await computeImageVisualKey(payload.data);
                if (payload.data === lastClipboardContent || (imgKey && imgKey === lastImageVisualKey)) {
                    return;
                }
                lastAutoSendErrorKey = '';
                const content = { type: 'image', data: payload.data, mimeType: payload.mimeType };
                if (await sendClipboardData(content)) {
                    lastClipboardContent = content.data;
                    lastImageVisualKey = imgKey;
                    addToHistory(content, 'sent');
                }
            }
        });
    }

    // File Transfer (Picker & Drag-Drop, Chunked, Encrypted)
    async function sendFile(file) {
        if (!file) return;
        if (syncPaused) {
            showNotification('Sync is paused. Resume sync to send files.');
            return;
        }
        if (!isConnected || !partnerConnected || !isSessionPaired()) {
            showNotification('Not connected to verified partner');
            return;
        }
        if (activeOutboundTransfer) {
            showNotification('A file transfer is already in progress');
            return;
        }
        if (file.size === 0) {
            showNotification('Cannot send an empty file');
            return;
        }
        if (file.size > sec.MAX_FILE_SIZE_BYTES) {
            showNotification(`File exceeds ${Math.floor(sec.MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB limit`);
            return;
        }

        const fileName = sec.sanitizeFileName(file.name);
        const mimeType = sec.sanitizeMimeType(file.type);
        const transferId = sec.generateRandomId(16);
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        const totalBytes = rawBytes.length;
        const totalChunks = Math.ceil(totalBytes / sec.FILE_CHUNK_RAW_BYTES);
        const sha256Hex = await sec.sha256Hex(rawBytes);

        activeOutboundTransfer = { transferId, cancelled: false };
        transferProgressBox.classList.remove('hidden');
        transferLabel.textContent = `Sending ${fileName} (0%)...`;
        transferProgressBar.value = 0;

        const ctrl = getActiveController();
        try {
            const startPkt = await ctrl.sendSessionMessage({
                v: sec.PROTOCOL_VERSION,
                type: 'file_start',
                transferId,
                fileName,
                mimeType,
                totalBytes,
                totalChunks,
                sha256Hex
            });
            await publishPacket(startPkt);

            for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
                if (!activeOutboundTransfer || activeOutboundTransfer.cancelled || syncPaused || !isSessionPaired()) {
                    try {
                        const cancelPkt = await ctrl.sendSessionMessage({
                            v: sec.PROTOCOL_VERSION,
                            type: 'file_cancel',
                            transferId,
                            reason: 'cancelled'
                        });
                        await publishPacket(cancelPkt);
                    } catch (_e) {}
                    showNotification('File transfer cancelled');
                    return;
                }
                const start = chunkIndex * sec.FILE_CHUNK_RAW_BYTES;
                const end = Math.min(start + sec.FILE_CHUNK_RAW_BYTES, totalBytes);
                const dataB64 = sec.bytesToBase64(rawBytes.subarray(start, end));
                const chunkPkt = await ctrl.sendSessionMessage({
                    v: sec.PROTOCOL_VERSION,
                    type: 'file_chunk',
                    transferId,
                    chunkIndex,
                    dataB64
                });
                await publishPacket(chunkPkt);
                const pct = Math.round(((chunkIndex + 1) / totalChunks) * 100);
                transferLabel.textContent = `Sending ${fileName} (${pct}%)...`;
                transferProgressBar.value = pct;
            }

            const blob = new Blob([rawBytes], { type: mimeType });
            const objectUrl = URL.createObjectURL(blob);
            addToHistory({
                type: 'file',
                data: fileName,
                fileName,
                mimeType,
                totalBytes,
                objectUrl
            }, 'sent');
            showNotification(`Sent encrypted file: ${fileName}`);
        } catch (err) {
            showNotification(err.message || 'File transfer failed');
        } finally {
            activeOutboundTransfer = null;
            if (inboundTransfers.size === 0) {
                transferProgressBox.classList.add('hidden');
                transferProgressBar.value = 0;
            }
        }
    }

    sendFileBtn.addEventListener('click', () => {
        filePickerInput.click();
    });

    filePickerInput.addEventListener('change', async (ev) => {
        const file = ev.target.files && ev.target.files[0];
        filePickerInput.value = '';
        if (file) {
            await sendFile(file);
        }
    });

    cancelTransferBtn.addEventListener('click', () => {
        if (activeOutboundTransfer) {
            activeOutboundTransfer.cancelled = true;
        }
    });

    clipboardPanel.addEventListener('dragover', (e) => {
        e.preventDefault();
        clipboardPanel.classList.add('drop-active');
    });

    clipboardPanel.addEventListener('dragleave', (e) => {
        if (!clipboardPanel.contains(e.relatedTarget)) {
            clipboardPanel.classList.remove('drop-active');
        }
    });

    clipboardPanel.addEventListener('drop', async (e) => {
        e.preventDefault();
        clipboardPanel.classList.remove('drop-active');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) {
            await sendFile(file);
        }
    });

    // Clipboard Logic
    async function readClipboardContent() {
        if (desktopApi && desktopApi.readClipboard) {
            const desktopContent = await desktopApi.readClipboard();
            if (!desktopContent) return null;
            if (desktopContent.type === 'image_oversized') {
                throw new Error(
                    `Image is too large (${Math.ceil(desktopContent.sizeBytes / 1024)} KB; max ~270 KB raw so encrypted payload stays under 500 KB)`
                );
            }
            if (desktopContent.type === 'image') {
                sec.validateImageContent(desktopContent.mimeType, desktopContent.data);
            }
            return desktopContent;
        }

        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
            const imageType = item.types.find((type) => sec.ALLOWED_IMAGE_MIMES.includes(type));
            if (imageType) {
                const blob = await item.getType(imageType);
                if (blob.size > sec.MAX_IMAGE_DATA_URL_LENGTH) {
                    throw new Error(
                        `Image is too large (${Math.ceil(blob.size / 1024)} KB; max ~270 KB raw so encrypted payload stays under 500 KB)`
                    );
                }
                const base64 = await blobToBase64(blob);
                sec.validateImageContent(imageType, base64);
                return {
                    type: 'image',
                    data: base64,
                    mimeType: imageType
                };
            }
            const unsupportedImage = item.types.find((type) => type.startsWith('image/'));
            if (unsupportedImage) {
                throw new Error(`Unsupported clipboard image format (${unsupportedImage}). Supported: PNG, JPEG, WebP, GIF.`);
            }
            const fileType = item.types.find((type) => type === 'application/x-webkit-file-list');
            if (fileType) {
                return {
                    type: 'file',
                    data: 'Use Send File or drag-and-drop to transfer files'
                };
            }
        }

        const text = await navigator.clipboard.readText();
        if (text) {
            return {
                type: 'text',
                data: text
            };
        }
        return null;
    }

    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    syncBtn.addEventListener('click', async () => {
        if (syncPaused) {
            showNotification('Sync is paused. Resume sync to send.');
            return;
        }
        if (!isConnected || !partnerConnected || !isSessionPaired()) {
            showNotification('Not connected to verified partner');
            return;
        }

        try {
            const content = await readClipboardContent();
            if (content) {
                if (await sendClipboardData(content)) {
                    if (content.type === 'image') {
                        lastImageVisualKey = await computeImageVisualKey(content.data);
                    }
                    addToHistory(content, 'sent');
                    showNotification(`${content.type.charAt(0).toUpperCase() + content.type.slice(1)} encrypted and sent!`);
                }
            } else {
                showNotification('Clipboard is empty');
            }
        } catch (err) {
            if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
                showNotification('Clipboard access denied. Paste into the box below to send.');
            } else {
                showNotification((err && err.message) || 'Failed to read clipboard');
            }
        }
    });

    copyLatestBtn.addEventListener('click', async () => {
        if (history.length === 0) return;
        await writeToClipboard({
            type: history[0].type,
            data: history[0].data,
            mimeType: history[0].mimeType
        });
    });

    quickSendBtn.addEventListener('click', async () => {
        const text = quickSendInput.value;
        if (!text) {
            showNotification('Paste or type text to send');
            return;
        }
        if (syncPaused) {
            showNotification('Sync is paused. Resume sync to send.');
            return;
        }
        if (!isConnected || !partnerConnected || !isSessionPaired()) {
            showNotification('Not connected to verified partner');
            return;
        }
        const content = { type: 'text', data: text, mimeType: null };
        if (await sendClipboardData(content)) {
            quickSendInput.value = '';
            addToHistory(content, 'sent');
            showNotification('Text encrypted and sent!');
        }
    });

    document.addEventListener('copy', () => {
        setTimeout(async () => {
            if (!desktopApi && autoSendEnabled && !syncPaused && isConnected && partnerConnected && isSessionPaired()) {
                await sendCurrentClipboardIfNew();
            }
        }, 100);
    });

    function startClipboardCheck() {
        stopClipboardCheck();
        if (desktopApi || !autoSendEnabled || syncPaused) return;
        clipboardCheckInterval = setInterval(async () => {
            if (autoSendEnabled && !syncPaused && isConnected && partnerConnected && isSessionPaired()) {
                await sendCurrentClipboardIfNew();
            }
        }, 1000);
    }

    async function sendCurrentClipboardIfNew() {
        if (clipboardReadInProgress || !autoSendEnabled || syncPaused) return;
        clipboardReadInProgress = true;
        try {
            const content = await readClipboardContent();
            if (!content) return;
            if (content.type === 'image') {
                const imgKey = await computeImageVisualKey(content.data);
                if (content.data === lastClipboardContent || (imgKey && imgKey === lastImageVisualKey)) {
                    return;
                }
                lastAutoSendErrorKey = '';
                if (await sendClipboardData(content)) {
                    lastClipboardContent = content.data;
                    lastImageVisualKey = imgKey;
                    addToHistory(content, 'sent');
                }
                return;
            }
            if (content.data === lastClipboardContent) return;
            lastAutoSendErrorKey = '';
            if (await sendClipboardData(content)) {
                lastClipboardContent = content.data;
                addToHistory(content, 'sent');
            }
        } catch (err) {
            const msg = (err && err.message) || '';
            if (msg && err.name !== 'NotAllowedError' && err.name !== 'SecurityError' && msg !== lastAutoSendErrorKey) {
                lastAutoSendErrorKey = msg;
                showNotification(msg);
            }
        } finally {
            clipboardReadInProgress = false;
        }
    }

    document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'visible' && isConnected && isSessionPaired()) {
            try {
                await sendSessionHeartbeat();
            } catch (_err) {}
            if (!desktopApi && autoSendEnabled && !syncPaused) {
                await sendCurrentClipboardIfNew();
            }
        }
    });

    function stopClipboardCheck() {
        if (clipboardCheckInterval) {
            clearInterval(clipboardCheckInterval);
            clipboardCheckInterval = null;
        }
    }

    async function sendClipboardData(content) {
        if (syncPaused) {
            showNotification('Sync is paused');
            return false;
        }
        if (!isConnected || !partnerConnected || !isSessionPaired()) {
            showNotification('Not connected to verified partner');
            return false;
        }

        const contentKey = `${content.type}:${content.mimeType || ''}:${content.data}`;
        const now = Date.now();
        if (contentKey === lastSentClipboardKey && now - lastSentClipboardAt < 5000) {
            showNotification('That clipboard item was already sent');
            return false;
        }

        let innerPayload;
        try {
            innerPayload = sec.validateInnerMessage({
                v: sec.PROTOCOL_VERSION,
                type: content.type,
                payload: content.data,
                mimeType: content.mimeType || null
            });
        } catch (err) {
            showNotification(err.message || 'Clipboard item failed validation');
            return false;
        }

        try {
            const ctrl = getActiveController();
            const pkt = await ctrl.sendSessionMessage(innerPayload);
            await publishPacket(pkt);
            lastSentClipboardKey = contentKey;
            lastSentClipboardAt = now;
            lastClipboardContent = content.data;
            return true;
        } catch (err) {
            showNotification(err.message || 'Failed to encrypt/send item');
            return false;
        }
    }

    async function convertImageDataUrlToPngBlob(dataUrl) {
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = dataUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (blob) resolve(blob);
                else reject(new Error('Failed to convert image to PNG'));
            }, 'image/png');
        });
    }

    async function writeToClipboard(content) {
        try {
            if (content.type === 'text') {
                if (desktopApi && desktopApi.writeClipboardText) {
                    await desktopApi.writeClipboardText(content.data);
                } else {
                    await navigator.clipboard.writeText(content.data);
                }
                showNotification('Received encrypted text');
                return;
            }
            if (content.type === 'image') {
                sec.validateImageContent(content.mimeType, content.data);
                if (desktopApi && desktopApi.writeClipboardImage) {
                    await desktopApi.writeClipboardImage(content.data);
                    showNotification('Received encrypted image');
                    return;
                }
                if (content.mimeType === 'image/gif') {
                    showNotification('Browser clipboard does not preserve GIFs — image saved in history (use Download)');
                    return;
                }
                const blob = content.mimeType === 'image/png'
                    ? base64ToBlob(content.data, 'image/png')
                    : await convertImageDataUrlToPngBlob(content.data);
                await navigator.clipboard.write([
                    new ClipboardItem({ 'image/png': blob })
                ]);
                showNotification('Received encrypted image');
                return;
            }
            if (content.type === 'file') {
                showNotification('Use the Download button on the file in history');
            }
        } catch (err) {
            if (err && err.name === 'NotAllowedError') {
                showNotification('Clipboard write blocked while unfocused — click Copy in history');
            } else {
                showNotification('Could not write to clipboard — item saved in history (click Copy)');
            }
        }
    }

    function base64ToBlob(dataUrl, mimeType) {
        sec.validateImageContent(mimeType, dataUrl);
        const commaIdx = dataUrl.indexOf(',');
        const byteCharacters = atob(dataUrl.slice(commaIdx + 1));
        const byteArray = new Uint8Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
            byteArray[i] = byteCharacters.charCodeAt(i);
        }
        return new Blob([byteArray], { type: mimeType });
    }

    function downloadImage(base64Data, mimeType) {
        try {
            sec.validateImageContent(mimeType, base64Data);
        } catch (err) {
            showNotification(err.message || 'Invalid image');
            return;
        }
        const ext = mimeType.split('/')[1];
        const link = document.createElement('a');
        link.href = base64Data;
        link.download = `clipboard-image-${Date.now()}.${ext}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showNotification('Image downloaded!');
    }

    function downloadFileItem(item) {
        if (!item.objectUrl) {
            showNotification('File blob is only available in the session where it was transferred');
            return;
        }
        const link = document.createElement('a');
        link.href = item.objectUrl;
        link.download = item.fileName || 'download.bin';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    // History Management (Search, Pin, Delete, Clear, Encrypted Persistence)
    function addToHistory(content, direction) {
        if (
            content.type !== 'file' &&
            history.length > 0 &&
            history[0].data === content.data &&
            history[0].type === content.type
        ) {
            return;
        }
        const item = {
            id: sec.generateRandomId(8),
            type: content.type,
            data: content.data,
            mimeType: content.mimeType || null,
            fileName: content.fileName || null,
            totalBytes: content.totalBytes || null,
            objectUrl: content.objectUrl || null,
            direction,
            timestamp: new Date(),
            pinned: false
        };
        history.unshift(item);

        // Trim oldest unpinned items beyond MAX_UNPINNED_HISTORY
        let unpinnedSeen = 0;
        for (let i = 0; i < history.length; i++) {
            if (!history[i].pinned) {
                unpinnedSeen += 1;
                if (unpinnedSeen > MAX_UNPINNED_HISTORY) {
                    const [removed] = history.splice(i, 1);
                    if (removed.objectUrl) URL.revokeObjectURL(removed.objectUrl);
                    i -= 1;
                }
            }
        }
        renderHistory();
        savePersistedHistory();
    }

    function togglePinItem(id) {
        const target = history.find((item) => item.id === id);
        if (!target) return;
        target.pinned = !target.pinned;
        renderHistory();
        savePersistedHistory();
    }

    function deleteHistoryItem(id) {
        const idx = history.findIndex((item) => item.id === id);
        if (idx === -1) return;
        const [removed] = history.splice(idx, 1);
        if (removed.objectUrl) URL.revokeObjectURL(removed.objectUrl);
        renderHistory();
        savePersistedHistory();
    }

    clearHistoryBtn.addEventListener('click', () => {
        const kept = [];
        history.forEach((item) => {
            if (item.pinned) {
                kept.push(item);
            } else if (item.objectUrl) {
                URL.revokeObjectURL(item.objectUrl);
            }
        });
        history = kept;
        renderHistory();
        savePersistedHistory();
        showNotification('Cleared unpinned history');
    });

    historySearchInput.addEventListener('input', () => {
        historySearchQuery = historySearchInput.value.trim().toLowerCase();
        renderHistory();
    });

    function getVisibleHistory() {
        const pinned = history.filter((item) => item.pinned);
        const unpinned = history.filter((item) => !item.pinned);
        const ordered = pinned.concat(unpinned);
        if (!historySearchQuery) return ordered;
        return ordered.filter((item) => {
            const hay = `${item.type} ${item.data || ''} ${item.fileName || ''} ${item.mimeType || ''}`.toLowerCase();
            return hay.includes(historySearchQuery);
        });
    }

    function renderHistory() {
        clearElement(historyStack);
        copyLatestBtn.disabled = history.length === 0;

        const visible = getVisibleHistory();
        if (visible.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state history-empty';
            empty.appendChild(createSvgIcon(INBOX_ICON_PATHS, 'var(--text-muted)', 24));

            const title = document.createElement('p');
            title.className = 'empty-state-title';
            title.textContent = historySearchQuery
                ? 'No history items match your search'
                : 'No clipboard history yet';

            const desc = document.createElement('p');
            desc.className = 'empty-state-desc';
            desc.textContent = historySearchQuery
                ? 'Try a different filter or clear the search input.'
                : 'Click Send Clipboard, paste text above, or drop a file here to sync.';

            empty.appendChild(title);
            empty.appendChild(desc);

            if (historySearchQuery) {
                const resetSearchBtn = document.createElement('button');
                resetSearchBtn.type = 'button';
                resetSearchBtn.className = 'secondary-btn btn-compact';
                resetSearchBtn.textContent = 'Clear Search';
                resetSearchBtn.addEventListener('click', () => {
                    historySearchInput.value = '';
                    historySearchQuery = '';
                    renderHistory();
                    historySearchInput.focus();
                });
                empty.appendChild(resetSearchBtn);
            }

            historyStack.appendChild(empty);
            return;
        }

        visible.forEach((item) => {
            const el = document.createElement('div');
            el.className = `history-item${item.pinned ? ' pinned' : ''}`;

            const contentWrap = document.createElement('div');
            contentWrap.className = 'history-content';

            if (item.type === 'image') {
                sec.validateImageContent(item.mimeType, item.data);
                const imgBox = document.createElement('div');
                imgBox.className = 'history-image';
                const img = document.createElement('img');
                img.src = item.data;
                img.alt = 'Synced clipboard image';
                imgBox.appendChild(img);
                contentWrap.appendChild(imgBox);
            } else if (item.type === 'file') {
                const fileBox = document.createElement('div');
                fileBox.className = 'history-file';
                fileBox.appendChild(createSvgIcon(FILE_ICON_PATHS, 'var(--accent-ink)', 16));
                const fileSpan = document.createElement('span');
                const sizePart = item.totalBytes ? ` (${formatBytes(item.totalBytes)})` : '';
                fileSpan.textContent = `${item.fileName || item.data}${sizePart}`;
                fileBox.appendChild(fileSpan);
                contentWrap.appendChild(fileBox);
            } else {
                const lines = item.data.split('\n');
                const isLong = lines.length > 3 || item.data.length > 200;
                const preview = isLong
                    ? (lines.slice(0, 2).join('\n').slice(0, 200) + '...')
                    : item.data;

                const textDiv = document.createElement('div');
                textDiv.className = `history-text ${isLong ? 'truncated' : ''}`;
                textDiv.textContent = preview;
                contentWrap.appendChild(textDiv);

                if (isLong) {
                    const expandBtn = document.createElement('button');
                    expandBtn.type = 'button';
                    expandBtn.className = 'expand-btn';
                    expandBtn.textContent = 'Show more';
                    expandBtn.setAttribute('aria-expanded', 'false');
                    expandBtn.addEventListener('click', () => {
                        const expanded = textDiv.classList.contains('expanded');
                        if (expanded) {
                            textDiv.textContent = preview;
                            textDiv.classList.remove('expanded');
                            textDiv.classList.add('truncated');
                            expandBtn.textContent = 'Show more';
                            expandBtn.setAttribute('aria-expanded', 'false');
                        } else {
                            textDiv.textContent = item.data;
                            textDiv.classList.remove('truncated');
                            textDiv.classList.add('expanded');
                            expandBtn.textContent = 'Show less';
                            expandBtn.setAttribute('aria-expanded', 'true');
                        }
                    });
                    contentWrap.appendChild(expandBtn);
                }
            }

            const timeRow = document.createElement('div');
            timeRow.className = 'history-time';

            const dirSpan = document.createElement('span');
            dirSpan.className = item.direction === 'sent' ? 'dir-sent' : 'dir-received';
            dirSpan.textContent = item.direction === 'sent' ? 'Sent' : 'Received';

            const timeObj = item.timestamp instanceof Date ? item.timestamp : new Date(item.timestamp);
            const timeStr = timeObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const typeBadge = document.createElement('span');
            typeBadge.className = 'type-badge';
            typeBadge.textContent = item.type.charAt(0).toUpperCase() + item.type.slice(1);

            const timeLabel = document.createElement('span');
            timeLabel.textContent = timeStr;

            timeRow.appendChild(dirSpan);
            timeRow.appendChild(timeLabel);
            timeRow.appendChild(typeBadge);
            if (item.pinned) {
                const pinBadge = document.createElement('span');
                pinBadge.className = 'pin-badge';
                pinBadge.textContent = 'Pinned';
                timeRow.appendChild(pinBadge);
            }
            contentWrap.appendChild(timeRow);

            const actionsWrap = document.createElement('div');
            actionsWrap.className = 'history-actions';

            const pinBtn = document.createElement('button');
            pinBtn.type = 'button';
            pinBtn.className = 'icon-btn pin-item-btn';
            pinBtn.title = item.pinned ? 'Unpin item' : 'Pin item';
            pinBtn.setAttribute('aria-label', item.pinned ? 'Unpin item' : 'Pin item');
            pinBtn.setAttribute('aria-pressed', String(Boolean(item.pinned)));
            setButtonIcon(pinBtn, PIN_ICON_PATHS, item.pinned ? 'var(--warning)' : 'currentColor');
            pinBtn.addEventListener('click', () => togglePinItem(item.id));
            actionsWrap.appendChild(pinBtn);

            if (item.type !== 'file') {
                const copyBtn = document.createElement('button');
                copyBtn.type = 'button';
                copyBtn.className = 'icon-btn copy-item-btn';
                copyBtn.title = 'Copy to clipboard';
                copyBtn.setAttribute('aria-label', 'Copy item to clipboard');
                setButtonIcon(copyBtn, COPY_ICON_PATHS);
                copyBtn.addEventListener('click', () => {
                    writeToClipboard({
                        type: item.type,
                        data: item.data,
                        mimeType: item.mimeType
                    });
                    flashCopyFeedback(copyBtn);
                });
                actionsWrap.appendChild(copyBtn);
            }

            if (item.type === 'image') {
                const dlBtn = document.createElement('button');
                dlBtn.type = 'button';
                dlBtn.className = 'icon-btn download-item-btn';
                dlBtn.title = 'Download image';
                dlBtn.setAttribute('aria-label', 'Download image');
                setButtonIcon(dlBtn, DOWNLOAD_ICON_PATHS);
                dlBtn.addEventListener('click', () => downloadImage(item.data, item.mimeType));
                actionsWrap.appendChild(dlBtn);
            } else if (item.type === 'file' && item.objectUrl) {
                const dlFileBtn = document.createElement('button');
                dlFileBtn.type = 'button';
                dlFileBtn.className = 'icon-btn download-item-btn';
                dlFileBtn.title = 'Download file';
                dlFileBtn.setAttribute('aria-label', `Download ${item.fileName || 'file'}`);
                setButtonIcon(dlFileBtn, DOWNLOAD_ICON_PATHS);
                dlFileBtn.addEventListener('click', () => downloadFileItem(item));
                actionsWrap.appendChild(dlFileBtn);
            }

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'icon-btn delete-item-btn';
            delBtn.title = 'Delete item';
            delBtn.setAttribute('aria-label', 'Delete history item');
            setButtonIcon(delBtn, TRASH_ICON_PATHS);
            delBtn.addEventListener('click', () => deleteHistoryItem(item.id));
            actionsWrap.appendChild(delBtn);

            el.appendChild(contentWrap);
            el.appendChild(actionsWrap);
            historyStack.appendChild(el);
        });
    }

    initNetwork();
});

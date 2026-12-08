document.addEventListener('DOMContentLoaded', () => {
    const sec = window.ClipbridgeSecurity;
    const cryptoMod = window.ClipbridgeCrypto;
    const netMod = window.ClipbridgeNetwork;
    const clipboardMod = window.ClipbridgeClipboard;
    const scannerMod = window.ClipbridgeScanner;
    const uiMod = window.ClipbridgeUI;
    if (!sec || !cryptoMod || !netMod || !clipboardMod || !scannerMod || !uiMod) {
        console.error('Clipbridge core module failed to load');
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
    const DEFAULT_BROKER_URL = netMod.DEFAULT_BROKER_URL;
    const HOSTED_WEB_URL = 'https://bhavishbn.github.io/clipbridge/';
    const HEARTBEAT_INTERVAL_MS = 20000;
    const HEARTBEAT_TIMEOUT_MS = 90000;
    const MAX_UNPINNED_HISTORY = 50;

    // State
    const desktopApi = window.clipbridgeDesktop && window.clipbridgeDesktop.isDesktop ? window.clipbridgeDesktop : null;
    const myClientId = 'cb_' + sec.generateRandomId(8);

    let activeBrokerUrl = netMod.getConfiguredBrokerUrl(sec);
    let identityKeyPair = null;
    let activeRole = 'host'; // 'host' | 'guest'
    let hostController = sec.createHostController({ deviceLabel: getDeviceLabel() });
    let guestController = null;
    let pendingAutoPairingCode = null;
    let currentPairingUrl = '';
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
    let pendingSharedItem = null;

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

    // UI Helpers (delegated to ClipbridgeUI)
    const clearElement = uiMod.clearElement;
    const setInlineError = uiMod.setInlineError;
    const createSvgIcon = uiMod.createSvgIcon;
    const flashCopyFeedback = uiMod.flashCopyFeedback;
    const CHECK_ICON_PATHS = uiMod.CHECK_ICON_PATHS;

    function initTheme() {
        uiMod.initTheme({
            themeToggleBtn,
            themeIconSun,
            themeIconMoon,
            themeToggleText,
            themeColorMeta
        });
    }

    // Identity & Storage Wrappers (delegated to ClipbridgeCrypto)
    function loadOrCreateIdentityKeyPair() {
        return cryptoMod.loadOrCreateIdentityKeyPair(sec);
    }

    function computeImageVisualKey(dataUrl) {
        return cryptoMod.computeImageVisualKey(dataUrl);
    }

    const loadTrustedDevices = () => cryptoMod.loadTrustedDevices();
    const saveTrustedDevices = (list) => cryptoMod.saveTrustedDevices(list);
    const findTrustedDevice = (fp) => cryptoMod.findTrustedDevice(fp);

    function renderTrustedDevices() {
        uiMod.renderTrustedDevices({
            list: loadTrustedDevices(),
            countEl: trustedCountEl,
            listEl: trustedDevicesList,
            onRevoke: revokeTrustedDevice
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
                d.fingerprint === trusted.fingerprint
                    ? { ...d, lastSeenAt: trusted.lastSeenAt, label: currentPeerLabel }
                    : d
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
                    if (res && res.disconnectPacket && isBrokerConnected()) {
                        try {
                            await publishPacket(res.disconnectPacket);
                        } catch (_e) {}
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
            await cryptoMod.saveEncryptedHistory(sec, history, historyPassphrase);
        } catch (_err) {
            showNotification('Failed to encrypt saved history');
        }
    }

    function wipeSavedHistoryStorage() {
        cryptoMod.clearEncryptedHistoryStorage();
        persistHistoryEnabled = false;
        historyPassphrase = null;
        persistHistoryToggle.checked = false;
        unlockHistoryBanner.classList.add('hidden');
        historyPassphraseBox.classList.add('hidden');
    }

    function openPassphrasePrompt(mode) {
        passphraseModalMode = mode;
        setInlineError(passphraseError, '');
        passphrasePromptLabel.textContent =
            mode === 'unlock'
                ? 'Enter passphrase to unlock saved encrypted history:'
                : 'Set a passphrase to encrypt locally saved history (min 4 chars):';
        historyPassphraseInput.value = '';
        historyPassphraseBox.classList.remove('hidden');
        historyPassphraseInput.focus();
    }

    function checkSavedEncryptedHistoryOnBoot() {
        if (cryptoMod.hasEncryptedHistory()) {
            unlockHistoryBanner.classList.remove('hidden');
        }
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
                    const unlocked = await cryptoMod.unlockEncryptedHistory(sec, pass);
                    if (!unlocked) {
                        unlockHistoryBanner.classList.add('hidden');
                        historyPassphraseBox.classList.add('hidden');
                        return;
                    }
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
        if (!isBrokerConnected() || !partnerConnected || !isSessionPaired()) {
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

    const mqttManager = netMod.createMqttManager({
        mqttLib: mqtt,
        sec,
        clientId: myClientId,
        onConnecting: (brokerUrl) => {
            activeBrokerUrl = brokerUrl;
            brokerUrlInput.value = activeBrokerUrl;
            updateStatus(`Connecting to ${new URL(activeBrokerUrl).hostname}...`, false);
        },
        onConnect: async () => {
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
        },
        onMessage: async (topic, message) => {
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
        },
        onError: () => {
            updateStatus('Connection Error - Retrying...', false);
        },
        onOffline: () => {
            updateStatus('Offline - Reconnecting...', false);
            stopHeartbeat();
            stopClipboardCheck();
        },
        onReconnect: () => {
            updateStatus('Reconnecting...', false);
        }
    });

    const isBrokerConnected = () => mqttManager.isBrokerConnected();
    const subscribeTopic = (topic, force = false) => mqttManager.subscribe(topic, force);
    const resubscribeAllTopics = () => mqttManager.resubscribeAll();
    const unsubscribeTopic = (topic) => mqttManager.unsubscribe(topic);
    const publishPacket = (packet, timeoutMs) => mqttManager.publishPacket(packet, timeoutMs);
    const connectMqttClient = (brokerUrl) => mqttManager.connect(brokerUrl);

    function getActiveController() {
        return activeRole === 'guest' && guestController ? guestController : hostController;
    }

    function isSessionPaired() {
        const ctrl = getActiveController();
        return Boolean(ctrl && ctrl.getPhase() === 'paired');
    }

    function renderHostPairingUI(pairingInfo) {
        currentPairingUrl = `${getPairingBaseUrl()}#k=${pairingInfo.pairingCode}`;
        uiMod.renderHostPairingUI({ myPeerIdEl, qrcodeContainer, pairingLink }, pairingInfo, currentPairingUrl);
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
            if (hostController.isPairingExpired() && isBrokerConnected()) {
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
        uiMod.clearHostPairingUI({
            myPeerIdEl,
            qrcodeContainer,
            pairingLink,
            pairingExpiryEl
        });
        currentPairingUrl = '';
    }

    function clearPartnerLwt() {
        if (partnerLwtVerifier) {
            unsubscribeTopic(partnerLwtVerifier.lwtTopic);
            partnerLwtVerifier = null;
        }
        partnerLwtDropped = false;
    }

    const transferManager = clipboardMod.createFileTransferManager({
        sec,
        getActiveController,
        publishPacket,
        isReady: () => isBrokerConnected() && partnerConnected && isSessionPaired(),
        isPaused: () => syncPaused,
        onProgress: (label, pct) => {
            transferProgressBox.classList.remove('hidden');
            transferLabel.textContent = label;
            transferProgressBar.value = pct;
        },
        onHideProgress: () => {
            transferProgressBox.classList.add('hidden');
            transferProgressBar.value = 0;
        },
        onNotify: (msg) => showNotification(msg),
        onFileReady: (content, dir) => addToHistory(content, dir)
    });

    function clearActiveFileTransfers() {
        transferManager.clearAll();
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

        if (isBrokerConnected()) {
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
        const lwtRecord = mqttManager.getMyLwtRecord();
        if (!lwtRecord || !isBrokerConnected() || !isSessionPaired()) return;
        try {
            const ctrl = getActiveController();
            const lwtPkt = await ctrl.sendSessionMessage({
                v: sec.PROTOCOL_VERSION,
                type: 'lwt_register',
                lwtTopic: lwtRecord.lwtTopic,
                lwtSid: lwtRecord.lwtSid,
                lwtSenderId: lwtRecord.lwtSenderId,
                lwtKeyB64: lwtRecord.lwtKeyB64
            });
            await publishPacket(lwtPkt);
        } catch (_err) {}
    }

    async function sendSessionHeartbeat() {
        if (!isBrokerConnected() || !isSessionPaired()) return;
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

    function handleIncomingFileMessage(msg) {
        return transferManager.handleIncoming(msg);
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
                if (
                    result.peerIdentity &&
                    result.peerIdentity.fingerprint &&
                    findTrustedDevice(result.peerIdentity.fingerprint)
                ) {
                    verifyTrustedBadge.textContent = `Remembered trusted device (${result.peerIdentity.fingerprint})`;
                    verifyTrustedBadge.classList.remove('hidden');
                }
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
                    try {
                        await publishPacket(result.rejectPacket);
                    } catch (_e) {}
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
                    try {
                        await publishPacket(result.rejectPacket);
                    } catch (_e) {}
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

    async function initDesktopControls() {
        if (!desktopApi) return;
        desktopSettingsCard.classList.remove('hidden');
        try {
            const settings = await desktopApi.getDesktopSettings();
            autoLaunchToggle.checked = Boolean(settings.openAtLogin);
            autoLaunchToggle.disabled = !settings.autoLaunchSupported;
            desktopShortcutsInfo.textContent = `Shortcuts: ${settings.sendShortcut} (Send Clipboard), ${settings.showShortcut} (Show Window). Closing minimizes to tray.`;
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
            validated = netMod.saveConfiguredBrokerUrl(sec, brokerUrlInput.value);
        } catch (err) {
            setInlineError(brokerError, err.message);
            showNotification(err.message, 'error');
            brokerUrlInput.focus();
            return;
        }
        hostController = sec.createHostController({
            deviceLabel: getDeviceLabel(),
            identityKeyPair
        });
        await connectMqttClient(validated);
        showNotification('Broker updated and reconnecting', 'info');
    });

    resetBrokerBtn.addEventListener('click', async () => {
        setInlineError(brokerError, '');
        netMod.clearConfiguredBrokerUrl();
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

        if (!isBrokerConnected()) {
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

    // QR Scanner (delegated to ClipbridgeScanner)
    scannerMod.createScannerController({
        sec,
        scanBtn,
        stopScanBtn,
        scannerPanel,
        scannerVideo,
        scannerHint,
        qrImageBtn,
        qrImageInput,
        onPairingCode: async (pairingCode) => {
            targetPeerIdInput.value = pairingCode;
            await startGuestPairing(pairingCode);
        }
    });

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
        navigator.clipboard
            .writeText(info.pairingCode)
            .then(() => {
                flashCopyFeedback(copyIdBtn);
            })
            .catch(() => {
                showNotification('Clipboard write permission denied');
            });
    });

    copyLinkBtn.addEventListener('click', () => {
        if (!currentPairingUrl) return;
        navigator.clipboard
            .writeText(currentPairingUrl)
            .then(() => {
                showNotification('Pairing link copied');
            })
            .catch(() => {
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
                try {
                    await publishPacket(res.rejectPacket);
                } catch (_e) {}
            }
        } catch (_e) {}
        showNotification('Pairing rejected; code rotated');
        if (activeRole === 'host') {
            await rotateHostPairing('rejected');
        } else {
            await resetGuestToHost();
        }
    });

    function updateStatus(message, connectedState, explicitKind = '') {
        uiMod.updateStatus({ statusText, statusDot, statusIndicator }, message, connectedState, explicitKind);
    }

    disconnectBtn.addEventListener('click', async () => {
        const ctrl = getActiveController();
        try {
            if (ctrl) {
                const res = await ctrl.disconnect();
                if (res && res.disconnectPacket && isBrokerConnected()) {
                    try {
                        await publishPacket(res.disconnectPacket);
                    } catch (_e) {}
                }
            }
        } catch (_e) {}
        await resetToWaiting('disconnect');
        showNotification('Disconnected');
    });

    function startHeartbeat() {
        stopHeartbeat();
        heartbeatInterval = setInterval(async () => {
            if (!isBrokerConnected() || !isSessionPaired()) return;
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

    function showNotification(message, level = 'auto') {
        uiMod.showNotification(toastRegion, message, level);
    }

    const downloadAppBtn = document.getElementById('downloadAppBtn');
    const downloadModal = document.getElementById('downloadModal');
    const closeModal = document.getElementById('closeModal');
    uiMod.setupDownloadModal({ downloadAppBtn, downloadModal, closeModal });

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
            if (!autoSendEnabled || syncPaused || !isBrokerConnected() || !partnerConnected || !isSessionPaired()) {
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

    // File Transfer & Clipboard I/O (delegated to ClipbridgeClipboard)
    function sendFile(file) {
        return transferManager.sendFile(file);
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
        transferManager.cancelOutbound();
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

    function readClipboardContent() {
        return clipboardMod.readClipboardContent({ sec, desktopApi });
    }

    syncBtn.addEventListener('click', async () => {
        if (syncPaused) {
            showNotification('Sync is paused. Resume sync to send.');
            return;
        }
        if (!isBrokerConnected() || !partnerConnected || !isSessionPaired()) {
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
                    showNotification(
                        `${content.type.charAt(0).toUpperCase() + content.type.slice(1)} encrypted and sent!`
                    );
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
        if (!isBrokerConnected() || !partnerConnected || !isSessionPaired()) {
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
            if (
                !desktopApi &&
                autoSendEnabled &&
                !syncPaused &&
                isBrokerConnected() &&
                partnerConnected &&
                isSessionPaired()
            ) {
                await sendCurrentClipboardIfNew();
            }
        }, 100);
    });

    function startClipboardCheck() {
        stopClipboardCheck();
        if (desktopApi || !autoSendEnabled || syncPaused) return;
        clipboardCheckInterval = setInterval(async () => {
            if (autoSendEnabled && !syncPaused && isBrokerConnected() && partnerConnected && isSessionPaired()) {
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
        if (document.visibilityState === 'visible' && isBrokerConnected() && isSessionPaired()) {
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
        if (!isBrokerConnected() || !partnerConnected || !isSessionPaired()) {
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

    function writeToClipboard(content) {
        return clipboardMod.writeToClipboard({
            sec,
            desktopApi,
            content,
            onNotify: (msg) => showNotification(msg)
        });
    }

    function downloadImage(base64Data, mimeType) {
        clipboardMod.downloadImage(sec, base64Data, mimeType, (msg) => showNotification(msg));
    }

    function downloadFileItem(item) {
        clipboardMod.downloadFileItem(item, (msg) => showNotification(msg));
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
        uiMod.renderHistory({
            sec,
            historyStack,
            copyLatestBtn,
            totalCount: history.length,
            visible: getVisibleHistory(),
            searchQuery: historySearchQuery,
            onClearSearch: () => {
                historySearchInput.value = '';
                historySearchQuery = '';
                renderHistory();
                historySearchInput.focus();
            },
            onTogglePin: togglePinItem,
            onCopyItem: (item) =>
                writeToClipboard({
                    type: item.type,
                    data: item.data,
                    mimeType: item.mimeType
                }),
            onDownloadImage: (item) => downloadImage(item.data, item.mimeType),
            onDownloadFile: (item) => downloadFileItem(item),
            onDeleteItem: deleteHistoryItem
        });
    }

    initNetwork();
});

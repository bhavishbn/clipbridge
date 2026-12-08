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
    const qrImageInput = document.getElementById('qrImageInput');

    const sharedBanner = document.getElementById('sharedBanner');
    const sharedBannerText = document.getElementById('sharedBannerText');
    const sendSharedBtn = document.getElementById('sendSharedBtn');
    const discardSharedBtn = document.getElementById('discardSharedBtn');

    const pairingContainer = document.getElementById('pairingContainer');
    const verificationPanel = document.getElementById('verificationPanel');
    const verifyPeerLabel = document.getElementById('verifyPeerLabel');
    const sasCodeEl = document.getElementById('sasCode');
    const verifyWaitStatus = document.getElementById('verifyWaitStatus');
    const confirmSasBtn = document.getElementById('confirmSasBtn');
    const rejectSasBtn = document.getElementById('rejectSasBtn');

    const connectionPanel = document.getElementById('connectionPanel');
    const clipboardPanel = document.getElementById('clipboardPanel');

    const statusDot = document.getElementById('statusDot');
    const statusText = document.getElementById('statusText');

    const historyStack = document.getElementById('historyStack');
    const pauseSyncBtn = document.getElementById('pauseSyncBtn');
    const autoSendToggle = document.getElementById('autoSendToggle');
    const syncBtn = document.getElementById('syncBtn');
    const copyLatestBtn = document.getElementById('copyLatestBtn');
    const disconnectBtn = document.getElementById('disconnectBtn');
    const quickSendInput = document.getElementById('quickSendInput');
    const quickSendBtn = document.getElementById('quickSendBtn');
    const syncHintText = document.getElementById('syncHintText');

    // Constants
    const BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
    const HOSTED_WEB_URL = 'https://bhavishbn.github.io/clipbridge/';
    const PUBLISH_TIMEOUT_MS = 10000;
    const HEARTBEAT_INTERVAL_MS = 20000;
    const HEARTBEAT_TIMEOUT_MS = 90000;
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const MAX_HISTORY = 7;

    // State
    const desktopApi = window.clipbridgeDesktop && window.clipbridgeDesktop.isDesktop
        ? window.clipbridgeDesktop
        : null;
    const myClientId = 'cb_' + sec.generateRandomId(8);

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

    let history = [];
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

    function clearElement(el) {
        while (el.firstChild) {
            el.removeChild(el.firstChild);
        }
    }

    function createSvgIcon(paths, strokeColor = 'currentColor') {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('width', '18');
        svg.setAttribute('height', '18');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', strokeColor);
        svg.setAttribute('stroke-width', '2');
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
            // Non-fatal if SW blocked by browser settings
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
        } catch (_err) {
            // Ignore share consumption failure
        }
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

    async function rotateHostPairing(reason) {
        activeRole = 'host';
        guestController = null;
        partnerConnected = false;
        stopHeartbeat();
        stopClipboardCheck();
        clearPartnerLwt();
        hideVerificationPanel();
        clearHostPairingUI();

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
        pairingContainer.classList.add('hidden');
        verificationPanel.classList.remove('hidden');
        verifyPeerLabel.textContent = peerLabel || 'Partner';
        sasCodeEl.textContent = sasCode;
        verifyWaitStatus.textContent = '';
        confirmSasBtn.disabled = false;
        updateStatus('Verify 6-digit security code...', true);
    }

    function hideVerificationPanel() {
        verificationPanel.classList.add('hidden');
        pairingContainer.classList.remove('hidden');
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
        } catch (_err) {
            // Non-fatal if reconnect is in progress
        }
    }

    async function sendSessionHeartbeat() {
        if (!isConnected || !isSessionPaired()) return;
        const ctrl = getActiveController();
        const pkt = await ctrl.sendSessionMessage({ v: sec.PROTOCOL_VERSION, type: 'heartbeat' });
        await publishPacket(pkt);
    }

    async function enterPairedSession(oldPairingTopic) {
        if (oldPairingTopic) {
            unsubscribeTopic(oldPairingTopic);
        }
        stopExpiryTimer();
        clearHostPairingUI();
        hideVerificationPanel();
        connectionPanel.classList.add('hidden');
        clipboardPanel.classList.remove('hidden');

        partnerConnected = true;
        partnerLwtDropped = false;
        syncPaused = false;
        autoSendEnabled = false;
        autoSendToggle.checked = false;
        updatePauseUI();
        lastHeartbeat = Date.now();
        targetPeerIdInput.value = '';
        updateStatus('Connected & E2EE Verified', true);
        startHeartbeat();
        await sendLwtRegistration();
        showNotification('Verified and encrypted session active');
    }

    function updatePauseUI() {
        if (syncPaused) {
            pauseSyncBtn.textContent = 'Resume Sync';
            pauseSyncBtn.classList.add('btn-paused');
            syncBtn.disabled = true;
            if (partnerConnected) {
                updateStatus('Sync Paused (E2EE Active)', true);
            }
        } else {
            pauseSyncBtn.textContent = 'Pause Sync';
            pauseSyncBtn.classList.remove('btn-paused');
            syncBtn.disabled = false;
            if (partnerConnected) {
                updateStatus('Connected & E2EE Verified', true);
            }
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
                await enterPairedSession(result.oldPairingTopic);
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
                if (msg.type === 'text' || msg.type === 'image' || msg.type === 'file') {
                    restorePartnerConnectedState();
                    const content = {
                        type: msg.type,
                        data: msg.payload,
                        mimeType: msg.mimeType || null
                    };
                    // Update echo guards before writing to local clipboard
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
        await rotateHostPairing('guest_reset');
    }

    async function resetToWaiting(reason) {
        stopHeartbeat();
        stopClipboardCheck();
        clearPartnerLwt();
        partnerConnected = false;
        syncPaused = false;
        autoSendEnabled = false;
        autoSendToggle.checked = false;
        updatePauseUI();

        connectionPanel.classList.remove('hidden');
        clipboardPanel.classList.add('hidden');
        history = [];
        renderHistory();
        stripUrlSecret();

        if (guestController) {
            unsubscribeTopic(guestController.getPairingTopic());
            unsubscribeTopic(guestController.getSessionTopic());
        }
        await rotateHostPairing(reason);
    }

    async function initNetwork() {
        if (syncHintText) {
            syncHintText.textContent = desktopApi
                ? '🔒 Desktop app supports background clipboard sync when Auto-send is enabled, or click Send Clipboard anytime.'
                : '🔒 Browsers restrict background clipboard access (especially on mobile). Tap "Send Clipboard" or paste above to send, and tap "Copy" on received items.';
        }
        registerServiceWorker();
        consumeInitialUrlParams();
        updateStatus('Connecting to Encrypted Relay...', false);

        try {
            myLwtRecord = await sec.createLwtRecord();
        } catch (_err) {
            updateStatus('Security initialization failed', false);
            return;
        }

        client = mqtt.connect(BROKER_URL, {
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
                // Intentionally ignore invalid/spoofed/replayed frames without logging payload contents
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

    async function startGuestPairing(rawInput) {
        let parsed;
        try {
            parsed = sec.parsePairingInput(rawInput);
        } catch (err) {
            showNotification(err.message);
            return;
        }

        const currentHostInfo = hostController.getPairingInfo();
        if (currentHostInfo && parsed.pairingCode === currentHostInfo.pairingCode) {
            showNotification('Cannot connect to your own device');
            return;
        }

        if (!isConnected) {
            showNotification('Not connected to relay yet. Please wait...');
            return;
        }

        try {
            updateStatus('Starting E2EE handshake...', false);
            stopExpiryTimer();
            if (currentHostInfo) {
                unsubscribeTopic(currentHostInfo.pairingTopic);
            }

            activeRole = 'guest';
            guestController = await sec.createGuestController({
                pairingInput: parsed.pairingCode,
                deviceLabel: getDeviceLabel()
            });

            await subscribeTopic(guestController.getPairingTopic());
            const helloPacket = await guestController.startHandshake();
            await publishPacket(helloPacket);
            updateStatus('Waiting for host verification...', true);
        } catch (_err) {
            showNotification('Failed to initiate secure pairing');
            await resetGuestToHost();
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
            } catch (_err) {
                // Fall back to jsQR below
            }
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
        if (!hasNative && !hasFallback) {
            scannerHint.textContent = 'QR scanning is unavailable here. Paste the #k= link or pairing code.';
            scannerPanel.classList.remove('hidden');
            return;
        }
        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            scannerVideo.srcObject = cameraStream;
            scannerPanel.classList.remove('hidden');
            scannerHint.textContent = hasNative
                ? 'Point your camera at the other device’s QR code.'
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
            scannerPanel.classList.remove('hidden');
        }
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
                await enterPairedSession(res.oldPairingTopic);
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

    function updateStatus(message, connectedState) {
        statusText.textContent = message;
        if (connectedState) {
            statusDot.classList.add('connected');
        } else {
            statusDot.classList.remove('connected');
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

    // Heartbeat mechanism (timer-only; longer background-safe timeouts)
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
            } catch (_err) {
                // Reconnect handler will recover
            }
        }, HEARTBEAT_INTERVAL_MS);
    }

    function stopHeartbeat() {
        if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
            heartbeatInterval = null;
        }
    }

    function showNotification(message) {
        const notification = document.createElement('div');
        notification.className = 'notification';
        notification.textContent = message;
        document.body.appendChild(notification);

        setTimeout(() => {
            notification.classList.add('fade-out');
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    }

    // Download App Modal Logic
    const downloadAppBtn = document.getElementById('downloadAppBtn');
    const downloadModal = document.getElementById('downloadModal');
    const closeModal = document.getElementById('closeModal');

    downloadAppBtn.addEventListener('click', () => {
        downloadModal.classList.remove('hidden');
    });

    closeModal.addEventListener('click', () => {
        downloadModal.classList.add('hidden');
    });

    downloadModal.addEventListener('click', (e) => {
        if (e.target === downloadModal) {
            downloadModal.classList.add('hidden');
        }
    });

    // PWA Installation Logic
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

    // Pause sync & opt-in auto-send controls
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

    // Electron preload clipboard watcher (works both focused and backgrounded)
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
                    data: 'File copying not supported in web browsers due to security restrictions'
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
        // Desktop app uses Electron main-process polling (via preload) so avoid running a duplicate poller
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
            } catch (_err) {
                // Reconnect handler will recover
            }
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
                showNotification('File copying not supported in web browsers');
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

    function addToHistory(content, direction) {
        if (history.length > 0 && history[0].data === content.data && history[0].type === content.type) {
            return;
        }
        const item = {
            type: content.type,
            data: content.data,
            mimeType: content.mimeType || null,
            direction,
            timestamp: new Date()
        };
        history.unshift(item);
        if (history.length > MAX_HISTORY) {
            history.pop();
        }
        renderHistory();
    }

    function renderHistory() {
        clearElement(historyStack);
        copyLatestBtn.disabled = history.length === 0;

        if (history.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'hint history-empty';
            empty.textContent = 'No clipboard history yet.';
            historyStack.appendChild(empty);
            return;
        }

        history.forEach((item) => {
            const el = document.createElement('div');
            el.className = 'history-item';

            const contentWrap = document.createElement('div');
            contentWrap.className = 'history-content';

            if (item.type === 'image') {
                sec.validateImageContent(item.mimeType, item.data);
                const imgBox = document.createElement('div');
                imgBox.className = 'history-image';
                const img = document.createElement('img');
                img.src = item.data;
                img.alt = 'Clipboard image';
                imgBox.appendChild(img);
                contentWrap.appendChild(imgBox);
            } else if (item.type === 'file') {
                const fileBox = document.createElement('div');
                fileBox.className = 'history-file';
                const fileSpan = document.createElement('span');
                fileSpan.textContent = `📁 ${item.data}`;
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
                    expandBtn.addEventListener('click', () => {
                        const expanded = textDiv.classList.contains('expanded');
                        if (expanded) {
                            textDiv.textContent = preview;
                            textDiv.classList.remove('expanded');
                            textDiv.classList.add('truncated');
                            expandBtn.textContent = 'Show more';
                        } else {
                            textDiv.textContent = item.data;
                            textDiv.classList.remove('truncated');
                            textDiv.classList.add('expanded');
                            expandBtn.textContent = 'Show less';
                        }
                    });
                    contentWrap.appendChild(expandBtn);
                }
            }

            const timeRow = document.createElement('div');
            timeRow.className = 'history-time';

            const dirSpan = document.createElement('span');
            dirSpan.className = item.direction === 'sent' ? 'dir-sent' : 'dir-received';
            dirSpan.textContent = item.direction === 'sent' ? '↑ Sent' : '↓ Received';

            const timeStr = item.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const typeBadge = document.createElement('span');
            typeBadge.className = 'type-badge';
            typeBadge.textContent = item.type.charAt(0).toUpperCase() + item.type.slice(1);

            timeRow.appendChild(dirSpan);
            timeRow.appendChild(document.createTextNode(` • ${timeStr} `));
            timeRow.appendChild(typeBadge);
            contentWrap.appendChild(timeRow);

            const actionsWrap = document.createElement('div');
            actionsWrap.className = 'history-actions';

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'icon-btn copy-item-btn';
            copyBtn.title = 'Copy to clipboard';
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

            if (item.type === 'image') {
                const dlBtn = document.createElement('button');
                dlBtn.type = 'button';
                dlBtn.className = 'icon-btn download-item-btn';
                dlBtn.title = 'Download image';
                setButtonIcon(dlBtn, DOWNLOAD_ICON_PATHS);
                dlBtn.addEventListener('click', () => {
                    downloadImage(item.data, item.mimeType);
                });
                actionsWrap.appendChild(dlBtn);
            }

            el.appendChild(contentWrap);
            el.appendChild(actionsWrap);
            historyStack.appendChild(el);
        });
    }

    initNetwork();
});

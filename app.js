document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const myPeerIdEl = document.getElementById('myPeerId');
    const copyIdBtn = document.getElementById('copyIdBtn');
    const qrcodeContainer = document.getElementById('qrcode');
    const targetPeerIdInput = document.getElementById('targetPeerId');
    const connectBtn = document.getElementById('connectBtn');
    const pairingLink = document.getElementById('pairingLink');
    const scanBtn = document.getElementById('scanBtn');
    const stopScanBtn = document.getElementById('stopScanBtn');
    const scannerPanel = document.getElementById('scannerPanel');
    const scannerVideo = document.getElementById('scannerVideo');
    const scannerHint = document.getElementById('scannerHint');
    
    const connectionPanel = document.getElementById('connectionPanel');
    const clipboardPanel = document.getElementById('clipboardPanel');
    
    const statusDot = document.getElementById('statusDot');
    const statusText = document.getElementById('statusText');
    
    const historyStack = document.getElementById('historyStack');
    const syncBtn = document.getElementById('syncBtn');
    const disconnectBtn = document.getElementById('disconnectBtn');
    const shareFileBtn = document.getElementById('shareFileBtn');
    const shareFileInput = document.getElementById('shareFileInput');
    const liveConnection = document.getElementById('liveConnection');
    const liveConnectionText = document.getElementById('liveConnectionText');

    // State
    const BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
    let client = null;
    let myDeviceId = '';
    let activeTopic = '';
    let history = [];
    const MAX_HISTORY = 7;
    let isConnected = false;
    let partnerConnected = false;
    let heartbeatInterval = null;
    let lastHeartbeat = 0;
    let clipboardCheckInterval = null;
    let lastClipboardContent = '';
    let lastSentClipboardKey = '';
    let lastSentClipboardAt = 0;
    let clipboardReadInProgress = false;
    const MAX_TRANSFER_BYTES = 8 * 1024 * 1024;
    let cameraStream = null;
    let scanFrame = null;

    // We need a unique client ID so we don't process our own messages
    const myClientId = 'client_' + Math.random().toString(16).substring(2, 10);

    function initNetwork() {
        updateStatus('Connecting to Cloud Relay...', false);
        
        // Generate a 5-character room code
        myDeviceId = Math.random().toString(36).substring(2, 7).toUpperCase();
        
        client = mqtt.connect(BROKER_URL, {
            clientId: myClientId,
            clean: true,
            connectTimeout: 10000,
            reconnectPeriod: 3000,
            keepalive: 60,
        });

        client.on('connect', () => {
            console.log('Connected to MQTT broker');
            isConnected = true;
            updateLiveConnection();
            
            // As the host, subscribe to our own room
            activeTopic = `clipbridge/room_${myDeviceId}`;
            client.subscribe(activeTopic, { qos: 1 }, (err) => {
                if (!err) {
                    setupHostUI();
                    startHeartbeat();
                } else {
                    console.error('Failed to subscribe to own topic');
                    updateStatus('Error connecting to room', false);
                }
            });
        });

        client.on('message', (topic, message) => {
            if (topic === activeTopic) {
                try {
                    const data = JSON.parse(message.toString());
                    // Ignore our own messages
                    if (data.sender !== myClientId) {
                        // If it's a ping from a partner joining the room, update the Host UI!
                        if (data.type === 'ping') {
                            partnerConnected = true;
                            lastHeartbeat = Date.now();
                            updateStatus('Partner Connected!', true);
                            updateLiveConnection();
                            connectionPanel.classList.add('hidden');
                            clipboardPanel.classList.remove('hidden');
                            startClipboardCheck();
                            // Send pong back
                            sendHeartbeat('pong');
                            return;
                        }

                        // If it's a pong, update partner status
                        if (data.type === 'pong' || data.type === 'heartbeat') {
                            partnerConnected = true;
                            lastHeartbeat = Date.now();
                            updateLiveConnection();
                            if (data.type === 'heartbeat') {
                                sendHeartbeat('heartbeat');
                            }
                            return;
                        }

                        // If it's a disconnect notification
                        if (data.type === 'disconnect') {
                            partnerConnected = false;
                            updateStatus('Partner Disconnected', true);
                            updateLiveConnection();
                            showNotification('Partner has disconnected');
                            return;
                        }

                        // Otherwise it's clipboard content (text, image, or file)
                        if (data.payload) {
                            const content = {
                                type: data.type || 'text',
                                data: data.payload,
                                mimeType: data.mimeType || null,
                                name: data.name || null,
                                status: 'sent'
                            };
                            addToHistory(content, 'received');
                            writeToClipboard(content);
                            showNotification(`Received ${content.type}`);
                        }
                    }
                } catch (e) {
                    console.error('Failed to parse message', e);
                }
            }
        });

        client.on('error', (err) => {
            console.error('MQTT error:', err);
            isConnected = false;
            updateStatus('Connection Error - Retrying...', false);
        });

        client.on('offline', () => {
            isConnected = false;
            partnerConnected = false;
            updateLiveConnection();
            updateStatus('Offline - Reconnecting...', false);
            stopHeartbeat();
            stopClipboardCheck();
        });

        client.on('reconnect', () => {
            updateStatus('Reconnecting...', false);
        });
    }

    function setupHostUI() {
        myPeerIdEl.textContent = myDeviceId;
        partnerConnected = false;
        updateStatus('Waiting for partner...', true);
        
        // Generate QR Code containing the full URL with ID
        const connectUrl = `${window.location.origin}${window.location.pathname}?connect=${myDeviceId}`;
        qrcodeContainer.innerHTML = '';
        pairingLink.href = connectUrl;
        pairingLink.textContent = connectUrl;
        pairingLink.hidden = false;
        if (typeof QRCode !== 'undefined') {
            try {
                new QRCode(qrcodeContainer, {
                    text: connectUrl,
                    width: 192,
                    height: 192,
                    colorDark: "#0f172a",
                    colorLight: "#ffffff",
                    correctLevel: QRCode.CorrectLevel.L
                });
            } catch (error) {
                console.error('QR code generation failed', error);
                qrcodeContainer.textContent = 'QR unavailable. Open the link below.';
            }
        } else {
            qrcodeContainer.textContent = 'QR library unavailable. Open the link below.';
        }

        // Check if we were launched from a QR code scan
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.has('connect')) {
            const targetId = urlParams.get('connect');
            targetPeerIdInput.value = targetId;
            // Auto connect
            setTimeout(() => connectBtn.click(), 500);
        }
    }

    async function startScanner() {
        if (!('BarcodeDetector' in window)) {
            scannerHint.textContent = 'This browser does not support camera QR scanning. Use your camera app or enter the Device ID.';
            scannerPanel.classList.remove('hidden');
            return;
        }
        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            scannerVideo.srcObject = cameraStream;
            scannerPanel.classList.remove('hidden');
            scannerHint.textContent = 'Point your camera at the other device’s QR code.';
            await scannerVideo.play();
            const detector = new BarcodeDetector({ formats: ['qr_code'] });
            const scan = async () => {
                if (!cameraStream) return;
                try {
                    const codes = await detector.detect(scannerVideo);
                    if (codes.length) {
                        const scanned = codes[0].rawValue;
                        let id = scanned;
                        try { id = new URL(scanned).searchParams.get('connect') || scanned; } catch (_) {}
                        id = id.trim().toUpperCase();
                        if (/^[A-Z0-9]{5}$/.test(id)) {
                            targetPeerIdInput.value = id;
                            stopScanner();
                            connectBtn.click();
                            return;
                        }
                        scannerHint.textContent = 'That QR code is not a Clipbridge pairing code.';
                    }
                } catch (error) {
                    console.warn('QR scan failed', error);
                }
                scanFrame = requestAnimationFrame(scan);
            };
            scanFrame = requestAnimationFrame(scan);
        } catch (error) {
            scannerHint.textContent = 'Could not open camera. Allow camera access or enter the Device ID.';
            scannerPanel.classList.remove('hidden');
        }
    }

    function stopScanner() {
        if (scanFrame) cancelAnimationFrame(scanFrame);
        scanFrame = null;
        if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
        cameraStream = null;
        scannerVideo.srcObject = null;
        scannerPanel.classList.add('hidden');
    }

    scanBtn.addEventListener('click', startScanner);
    stopScanBtn.addEventListener('click', stopScanner);
    window.addEventListener('pagehide', stopScanner);

    // Connect to another peer's room
    connectBtn.addEventListener('click', () => {
        const targetId = targetPeerIdInput.value.trim().toUpperCase();
        if (!targetId) {
            showNotification('Please enter a Device ID');
            return;
        }

        if (targetId === myDeviceId) {
            showNotification('Cannot connect to your own device');
            return;
        }

        if (!isConnected) {
            showNotification('Not connected to server. Please wait...');
            return;
        }

        updateStatus('Joining Room...', false);
        
        // Unsubscribe from our old room, subscribe to the target room
        client.unsubscribe(activeTopic);
        activeTopic = `clipbridge/room_${targetId}`;
        
        client.subscribe(activeTopic, { qos: 1 }, (err) => {
            if (!err) {
                partnerConnected = true;
                lastHeartbeat = Date.now();
                updateStatus('Connected & Linked!', true);
                updateLiveConnection();
                // Switch UI
                connectionPanel.classList.add('hidden');
                clipboardPanel.classList.remove('hidden');
                startHeartbeat();
                startClipboardCheck();
                
                // Send a ping so the other side knows we joined
                sendHeartbeat('ping');
                showNotification('Connected to partner!');
            } else {
                showNotification('Failed to join room. Please try again.');
                updateStatus('Failed to join', false);
                // Re-subscribe to own room
                activeTopic = `clipbridge/room_${myDeviceId}`;
                client.subscribe(activeTopic);
            }
        });
    });

    // Copy ID button
    copyIdBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(myPeerIdEl.textContent).then(() => {
            const originalIcon = copyIdBtn.innerHTML;
            copyIdBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>';
            setTimeout(() => {
                copyIdBtn.innerHTML = originalIcon;
            }, 2000);
        });
    });

    // UI Updates
    function updateStatus(message, isConnected) {
        statusText.textContent = message;
        if (isConnected) {
            statusDot.classList.add('connected');
        } else {
            statusDot.classList.remove('connected');
        }
    }

    function updateLiveConnection() {
        if (!liveConnection) return;
        const state = !isConnected ? 'offline' : partnerConnected ? 'connected' : 'waiting';
        liveConnection.dataset.state = state;
        liveConnectionText.textContent = state === 'connected' ? 'Connected to partner' : state === 'waiting' ? 'Relay connected · waiting for partner' : 'Reconnecting to relay…';
    }

    disconnectBtn.addEventListener('click', () => {
        // Send disconnect notification to partner
        if (partnerConnected && isConnected) {
            client.publish(activeTopic, JSON.stringify({ sender: myClientId, type: 'disconnect' }));
        }
        
        stopHeartbeat();
        stopClipboardCheck();
        partnerConnected = false;
        
        // Switch back to our own room
        client.unsubscribe(activeTopic);
        activeTopic = `clipbridge/room_${myDeviceId}`;
        client.subscribe(activeTopic, { qos: 1 });
        
        connectionPanel.classList.remove('hidden');
        clipboardPanel.classList.add('hidden');
        updateStatus('Waiting for partner...', true);
        history = [];
        renderHistory();
        
        // Clear the URL parameter so it doesn't auto-connect on refresh
        window.history.replaceState({}, document.title, window.location.pathname);
        showNotification('Disconnected');
    });

    // Heartbeat mechanism to detect partner disconnection
    function startHeartbeat() {
        stopHeartbeat();
        heartbeatInterval = setInterval(() => {
            if (isConnected && partnerConnected) {
                // Check if partner is still alive (no heartbeat for 10 seconds)
                if (Date.now() - lastHeartbeat > 10000) {
                    partnerConnected = false;
                    updateStatus('Partner Disconnected', true);
                    updateLiveConnection();
                    showNotification('Partner has disconnected');
                } else {
                    sendHeartbeat('heartbeat');
                }
            }
        }, 5000);
    }

    function stopHeartbeat() {
        if (heartbeatInterval) {
            clearInterval(heartbeatInterval);
            heartbeatInterval = null;
        }
    }

    function sendHeartbeat(type) {
        if (client && client.connected && activeTopic) {
            client.publish(activeTopic, JSON.stringify({
                sender: myClientId,
                type: type
            }));
        }
    }

    // Notification system
    function showNotification(message) {
        // Create notification element
        const notification = document.createElement('div');
        notification.className = 'notification';
        notification.textContent = message;
        document.body.appendChild(notification);
        
        // Remove after 3 seconds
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
        installAppBtn.style.display = 'inline-block';
    });

    installAppBtn.addEventListener('click', async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                installAppBtn.style.display = 'none';
                showNotification('App installed successfully!');
            } else {
                showNotification('App installation cancelled');
            }
            deferredPrompt = null;
        }
    });

    window.addEventListener('appinstalled', () => {
        installAppBtn.style.display = 'none';
        showNotification('App installed successfully!');
    });

    // Clipboard Logic

    async function readClipboardContent() {
        try {
            const clipboardItems = await navigator.clipboard.read();
            for (const item of clipboardItems) {
                const dataType = item.types.find(type => type.startsWith('image/')) || item.types.find(type => type !== 'text/plain' && type !== 'text/html');
                if (dataType) {
                    const blob = await item.getType(dataType);
                    if (blob.size > MAX_TRANSFER_BYTES) {
                        showNotification('Clipboard item is larger than the 8 MB transfer limit');
                        return null;
                    }
                    return { type: dataType.startsWith('image/') ? 'image' : 'file', data: await blobToBase64(blob), mimeType: dataType, name: `clipboard.${extensionForMime(dataType)}` };
                }
            }

            // If no image or file, try text
            const text = await navigator.clipboard.readText();
            if (text) {
                return {
                    type: 'text',
                    data: text
                };
            }
        } catch (err) {
            console.error('Failed to read clipboard:', err);
        }
        return null;
    }

    function extensionForMime(mimeType) {
        const known = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf', 'application/zip': 'zip' };
        return known[mimeType] || (mimeType.split('/')[1] || 'bin').replace(/[^a-z0-9.+-]/gi, '');
    }

    shareFileBtn.addEventListener('click', () => shareFileInput.click());
    shareFileInput.addEventListener('change', async () => {
        for (const file of shareFileInput.files) {
            if (file.size > MAX_TRANSFER_BYTES) {
                showNotification(`${file.name} exceeds the 8 MB transfer limit`);
                continue;
            }
            const content = { type: file.type.startsWith('image/') ? 'image' : 'file', data: await blobToBase64(file), mimeType: file.type || 'application/octet-stream', name: file.name };
            sendClipboardData(content);
        }
        shareFileInput.value = '';
    });

    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    syncBtn.addEventListener('click', async () => {
        if (!isConnected || !partnerConnected) {
            showNotification('Not connected to any partner');
            return;
        }

        try {
            const content = await readClipboardContent();
            if (content) {
                if (sendClipboardData(content)) {
                    showNotification(`${content.type.charAt(0).toUpperCase() + content.type.slice(1)} synced!`);
                } else {
                    showNotification('That clipboard item was already sent');
                }
            } else {
                showNotification('Clipboard is empty');
            }
        } catch (err) {
            console.error('Failed to read clipboard contents: ', err);
            showNotification('Clipboard access denied. Check browser permissions.');
        }
    });

    document.addEventListener('copy', () => {
        setTimeout(async () => {
            try {
                if (isConnected && partnerConnected && !clipboardPanel.classList.contains('hidden')) {
                    await sendCurrentClipboardIfNew();
                }
            } catch (err) {
                console.warn('Auto-sync failed. Use manual push button.', err);
            }
        }, 100);
    });

    // Periodic clipboard check (for copies from other apps)
    function startClipboardCheck() {
        stopClipboardCheck();
        clipboardCheckInterval = setInterval(async () => {
            if (isConnected && partnerConnected && !clipboardPanel.classList.contains('hidden')) {
                await sendCurrentClipboardIfNew();
            }
        }, 1000); // Check every second
    }

    async function sendCurrentClipboardIfNew() {
        if (clipboardReadInProgress) return;
        clipboardReadInProgress = true;
        try {
            const content = await readClipboardContent();
            if (!content || content.data === lastClipboardContent) return;
            if (sendClipboardData(content)) {
                lastClipboardContent = content.data;
            }
        } catch (err) {
            console.warn('Clipboard check failed:', err);
        } finally {
            clipboardReadInProgress = false;
        }
    }

    // Check clipboard immediately when tab becomes visible
    document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'visible' && isConnected && partnerConnected && !clipboardPanel.classList.contains('hidden')) {
            await sendCurrentClipboardIfNew();
        }
    });

    function stopClipboardCheck() {
        if (clipboardCheckInterval) {
            clearInterval(clipboardCheckInterval);
            clipboardCheckInterval = null;
        }
    }

    function sendClipboardData(content, allowRetry = false) {
        if (isConnected && partnerConnected && activeTopic) {
            const contentKey = `${content.type}:${content.mimeType || ''}:${content.data}`;
            const now = Date.now();
            if (!allowRetry && contentKey === lastSentClipboardKey && now - lastSentClipboardAt < 5000) {
                return false;
            }
            const item = addToHistory(content, 'sent', 'sending');
            if (!item) return false;
            const payload = JSON.stringify({
                sender: myClientId,
                type: content.type,
                payload: content.data,
                mimeType: content.mimeType || null,
                name: content.name || null
            });
            client.publish(activeTopic, payload, { qos: 1 }, (error) => {
                item.status = error ? 'failed' : 'sent';
                item.error = error ? error.message : '';
                renderHistory();
            });
            lastSentClipboardKey = contentKey;
            lastSentClipboardAt = now;
            lastClipboardContent = content.data;
            return true;
        } else {
            addToHistory(content, 'sent', 'failed');
            showNotification('Not connected to partner');
            return false;
        }
    }

    async function writeToClipboard(content) {
        try {
            if (content.type === 'text') {
                await navigator.clipboard.writeText(content.data);
            } else if (content.type === 'image') {
                const blob = await base64ToBlob(content.data, content.mimeType);
                await navigator.clipboard.write([
                    new ClipboardItem({
                        [content.mimeType]: blob
                    })
                ]);
            } else if (content.type === 'file') {
                downloadFile(content.data, content.mimeType, content.name);
                return;
            }
        } catch (err) {
            console.error('Failed to write to clipboard:', err);
            showNotification('Failed to write to clipboard. Check permissions.');
        }
    }

    function base64ToBlob(base64, mimeType) {
        const byteCharacters = atob(base64.split(',')[1]);
        const byteArrays = [];
        const sliceSize = 512;

        for (let offset = 0; offset < byteCharacters.length; offset += sliceSize) {
            const slice = byteCharacters.slice(offset, offset + sliceSize);
            const byteNumbers = new Array(slice.length);
            for (let i = 0; i < slice.length; i++) {
                byteNumbers[i] = byteCharacters.charCodeAt(i);
            }
            const byteArray = new Uint8Array(byteNumbers);
            byteArrays.push(byteArray);
        }

        return new Blob(byteArrays, { type: mimeType });
    }

    function downloadFile(base64Data, mimeType, name) {
        const link = document.createElement('a');
        link.href = base64Data;
        link.download = name || `clipbridge-${Date.now()}.${extensionForMime(mimeType || 'application/octet-stream')}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showNotification('Download started');
    }

    // History Stack Logic
    function addToHistory(content, direction, status = 'sent') {
        const existing = history.find(item => item.direction === direction && item.data === content.data && item.type === content.type && item.status === 'sending');
        if (existing) return existing;
        if (status === 'sending') {
            const retryItem = history.find(item => item.direction === direction && item.data === content.data && item.type === content.type && item.status === 'failed');
            if (retryItem) {
                retryItem.status = 'sending';
                retryItem.error = '';
                renderHistory();
                return retryItem;
            }
        }
        if (history.length > 0 && history[0].data === content.data && history[0].type === content.type && history[0].direction === direction) return null;

        const item = {
            type: content.type,
            data: content.data,
            mimeType: content.mimeType || null,
            name: content.name || null,
            direction: direction,
            status,
            timestamp: new Date()
        };

        history.unshift(item);
        if (history.length > MAX_HISTORY) {
            history.pop();
        }
        renderHistory();
        return item;
    }

    function renderHistory() {
        historyStack.innerHTML = '';
        
        if (history.length === 0) {
            historyStack.innerHTML = '<div class="hint" style="text-align: center; padding: 20px;">No clipboard history yet.</div>';
            return;
        }

        history.forEach((item, index) => {
            const el = document.createElement('div');
            el.className = 'history-item';

            const timeStr = item.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const dirIcon = item.direction === 'sent'
                ? '<span style="color: var(--primary);">↑ Sent</span>'
                : '<span style="color: var(--success);">↓ Received</span>';

            const typeBadge = `<span class="type-badge">${item.type.charAt(0).toUpperCase() + item.type.slice(1)}</span>`;
            const transferState = item.direction === 'sent'
                ? `<span class="transfer-state ${item.status || 'sent'}">${item.status === 'sending' ? 'Sending…' : item.status === 'failed' ? 'Not sent' : 'Sent'}</span>`
                : '';
            const retryBtnHtml = item.direction === 'sent' && item.status === 'failed'
                ? `<button class="retry-item-btn secondary-btn" data-index="${index}" type="button">Try again</button>`
                : '';

            let contentHtml = '';

            if (item.type === 'image') {
                contentHtml = `
                    <div class="history-image">
                        <img src="${item.data}" alt="Clipboard image" />
                    </div>
                `;
            } else if (item.type === 'file') {
                contentHtml = `
                    <div class="history-file">
                        <span>📁 ${escapeHtml(item.name || 'Shared file')}</span>
                    </div>
                `;
            } else {
                // Text content
                const lines = item.data.split('\n');
                const lineCount = lines.length;
                const isLong = lineCount > 3 || item.data.length > 200;
                const isMultiline = lineCount > 1;

                let displayText = escapeHtml(item.data);
                let showExpandBtn = false;

                if (isLong) {
                    const previewLines = lines.slice(0, 2).join('\n');
                    displayText = escapeHtml(previewLines);
                    if (item.data.length > 200) {
                        displayText = displayText.substring(0, 200) + '...';
                    }
                    showExpandBtn = true;
                }

                const lineCountBadge = isMultiline
                    ? `<span class="line-count-badge">${lineCount} lines</span>`
                    : '';

                contentHtml = `
                    <div class="history-text ${showExpandBtn ? 'truncated' : ''}" data-full-text="${escapeHtml(item.data)}">${displayText}</div>
                    ${showExpandBtn ? `<button class="expand-btn" data-index="${index}">Show more</button>` : ''}
                `;
            }

            const downloadBtnHtml = item.type === 'image' || item.type === 'file'
                ? `<button class="icon-btn download-item-btn" title="Download file" data-index="${index}">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                   </button>`
                : '';

            el.innerHTML = `
                <div class="history-content">
                    ${contentHtml}
                    <div class="history-time">${dirIcon} • ${timeStr} ${typeBadge} ${transferState}</div>
                </div>
                <div class="history-actions">
                    <button class="icon-btn copy-item-btn" title="Copy to clipboard" data-index="${index}">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                    </button>
                    ${downloadBtnHtml}
                    ${retryBtnHtml}
                </div>
            `;
            historyStack.appendChild(el);
        });

        document.querySelectorAll('.copy-item-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = e.currentTarget.getAttribute('data-index');
                const item = history[index];
                writeToClipboard({
                    type: item.type,
                    data: item.data,
                    mimeType: item.mimeType
                });

                const svg = e.currentTarget.querySelector('svg');
                svg.innerHTML = '<polyline points="20 6 9 17 4 12"></polyline>';
                svg.setAttribute('stroke', 'var(--success)');
                setTimeout(() => {
                    svg.innerHTML = '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>';
                    svg.setAttribute('stroke', 'currentColor');
                }, 1000);
            });
        });

        document.querySelectorAll('.download-item-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = e.currentTarget.getAttribute('data-index');
                const item = history[index];
                downloadFile(item.data, item.mimeType, item.name);
            });
        });

        document.querySelectorAll('.retry-item-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const item = history[Number(e.currentTarget.dataset.index)];
                if (item) sendClipboardData(item, true);
            });
        });

        // Add expand/collapse functionality
        document.querySelectorAll('.expand-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = e.currentTarget.getAttribute('data-index');
                const textEl = e.currentTarget.parentElement.querySelector('.history-text');
                const isExpanded = textEl.classList.contains('expanded');

                if (isExpanded) {
                    textEl.textContent = textEl.textContent.substring(0, 200) + '...';
                    textEl.classList.remove('expanded');
                    textEl.classList.add('truncated');
                    e.currentTarget.textContent = 'Show more';
                } else {
                    textEl.textContent = textEl.getAttribute('data-full-text');
                    textEl.classList.remove('truncated');
                    textEl.classList.add('expanded');
                    e.currentTarget.textContent = 'Show less';
                }
            });
        });
    }

    function escapeHtml(unsafe) {
        return unsafe
             .replace(/&/g, "&amp;")
             .replace(/</g, "&lt;")
             .replace(/>/g, "&gt;")
             .replace(/"/g, "&quot;")
             .replace(/'/g, "&#039;");
    }

    // Start
    initNetwork();
});

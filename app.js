document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const myPeerIdEl = document.getElementById('myPeerId');
    const copyIdBtn = document.getElementById('copyIdBtn');
    const qrcodeContainer = document.getElementById('qrcode');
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
    const pairing = window.ClipbridgePairing;
    let client = null;
    let myDeviceId = '';
    let hostOffer = null;
    let incomingOffer = pairing.readOffer(window.location.href);
    let pairSecret = '';
    const pendingTransfers = new Map();
    const pendingChunkAcks = new Map();
    const incomingTransfers = new Map();
    const completedTransfers = new Set();
    const TRANSFER_CHUNK_BYTES = 24 * 1024;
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
    const desktopBridge = window.clipbridgeDesktop || null;

    // Electron can read OS-level copied files and folders, which browser clipboard APIs cannot expose.
    try {
        if (desktopBridge) desktopBridge.onCopiedFiles(files => {
            for (const file of files) {
                if (file.error) {
                    addToHistory({ type: 'file', name: file.name, data: '', mimeType: 'application/octet-stream' }, 'sent', 'failed');
                    showNotification(`${file.name}: ${file.error}`);
                    continue;
                }
                sendClipboardData({ type: 'file', data: file.data, mimeType: 'application/octet-stream', name: file.name });
            }
        });
    } catch (_) {
        // Standard browsers do not expose copied file paths; file/folder clipboard transfer needs the desktop app.
    }

    // We need a unique client ID so we don't process our own messages
    const myClientId = 'client_' + Math.random().toString(16).substring(2, 10);

    function displayCodeFor(offer) {
        const code = offer.displayCode;
        return `${code.slice(0, 3)} ${code.slice(3)}`;
    }

    function initNetwork() {
        updateStatus('Connecting to Cloud Relay...', false);
        
        try {
            hostOffer = pairing.createOffer();
            myDeviceId = hostOffer.roomId;
            pairSecret = hostOffer.secret;
        } catch (error) {
            updateStatus(error.message, false);
            return;
        }
        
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

        client.on('message', async (topic, message) => {
            if (topic === activeTopic) {
                try {
                    const envelope = JSON.parse(message.toString());
                    if (!pairSecret) return;
                    const data = await pairing.decrypt(pairSecret, envelope);
                    // Ignore our own messages
                    if (data.sender !== myClientId) {
                        if (data.type === 'transfer-ack') {
                            const pending = pendingTransfers.get(data.transferId);
                            if (pending) {
                                pending.item.status = 'sent';
                                pending.item.progress = 100;
                                renderHistory();
                                pending.resolve(true);
                                pendingTransfers.delete(data.transferId);
                            }
                            return;
                        }
                        if (data.type === 'transfer-chunk-ack') {
                            const pending = pendingChunkAcks.get(`${data.transferId}:${data.index}`);
                            if (pending) {
                                pending.resolve();
                                pendingChunkAcks.delete(`${data.transferId}:${data.index}`);
                            }
                            return;
                        }
                        if (data.type === 'transfer-start') {
                            if (!Number.isInteger(data.size) || data.size < 0 || data.size > MAX_TRANSFER_BYTES ||
                                !Number.isInteger(data.chunkCount) || data.chunkCount !== Math.ceil(data.size / TRANSFER_CHUNK_BYTES) ||
                                !data.metadata || typeof data.metadata.type !== 'string') return;
                            if (completedTransfers.has(data.transferId)) {
                                sendSecurePacket({ sender: myClientId, type: 'transfer-ack', transferId: data.transferId });
                            } else if (!incomingTransfers.has(data.transferId)) {
                                incomingTransfers.set(data.transferId, { metadata: data.metadata, chunks: new Array(data.chunkCount), received: 0 });
                            }
                            return;
                        }
                        if (data.type === 'transfer-chunk') {
                            const incoming = incomingTransfers.get(data.transferId);
                            if (incoming && Number.isInteger(data.index) && data.index >= 0 && data.index < incoming.chunks.length) {
                                if (!incoming.chunks[data.index]) {
                                    incoming.chunks[data.index] = data.payload;
                                    incoming.received++;
                                }
                                sendSecurePacket({ sender: myClientId, type: 'transfer-chunk-ack', transferId: data.transferId, index: data.index });
                            }
                            return;
                        }
                        if (data.type === 'transfer-end') {
                            const incoming = incomingTransfers.get(data.transferId);
                            if (!incoming || incoming.received !== incoming.chunks.length) return;
                            incomingTransfers.delete(data.transferId);
                            completedTransfers.add(data.transferId);
                            const content = await restoreTransfer(incoming.metadata, incoming.chunks);
                            const historyItem = addToHistory(content, 'received');
                            await writeToClipboard(content);
                            await sendSecurePacket({ sender: myClientId, type: 'transfer-ack', transferId: data.transferId });
                            if (historyItem) showNotification(`Received ${content.name || content.type}`);
                            return;
                        }
                        // If it's a ping from a partner joining the room, update the Host UI!
                        if (data.type === 'ping') {
                            if (partnerConnected) return;
                            if (!hostOffer || Date.now() > hostOffer.expiresAt) {
                                showNotification('This pairing code expired. Refresh the host device to create a new one.');
                                return;
                            }
                            if (!window.confirm('A device wants to connect. Approve this pairing?')) return;
                            partnerConnected = true;
                            lastHeartbeat = Date.now();
                            updateStatus('Partner Connected!', true);
                            updateLiveConnection();
                            connectionPanel.classList.add('hidden');
                            clipboardPanel.classList.remove('hidden');
                            startClipboardCheck();
                            // Host approval is sent only after the confirmation above.
                            sendSecurePacket({ sender: myClientId, type: 'pair-approved' });
                            return;
                        }

                        // If it's a pong, update partner status
                        if (data.type === 'pong' || data.type === 'heartbeat') {
                            partnerConnected = true;
                            lastHeartbeat = Date.now();
                            updateLiveConnection();
                            return;
                        }

                        if (data.type === 'pair-approved') {
                            partnerConnected = true;
                            lastHeartbeat = Date.now();
                            updateStatus('Partner Connected!', true);
                            updateLiveConnection();
                            connectionPanel.classList.add('hidden');
                            clipboardPanel.classList.remove('hidden');
                            startHeartbeat();
                            startClipboardCheck();
                            showNotification('Pairing approved');
                            if (incomingOffer) window.history.replaceState({}, document.title, window.location.pathname);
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

                    }
                } catch (e) {
                    console.error('Failed to parse message', e);
                }
            }
        });

        client.on('error', (err) => {
            console.error('MQTT error:', err);
            isConnected = false;
            updateLiveConnection();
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
        myPeerIdEl.textContent = displayCodeFor(hostOffer);
        partnerConnected = false;
        updateStatus('Waiting for partner...', true);
        
        // Generate QR Code containing the full URL with ID
        const connectUrl = pairing.offerUrl(window.location.href.split(/[?#]/)[0], hostOffer);
        qrcodeContainer.innerHTML = '';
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
                qrcodeContainer.textContent = 'QR unavailable. Reload to try again.';
            }
        } else {
            qrcodeContainer.textContent = 'QR library unavailable. Reload to try again.';
        }

        // Check if we were launched from a QR code scan
        if (incomingOffer && incomingOffer.expiresAt > Date.now()) {
            // Auto connect
            setTimeout(connectToOffer, 500);
        }
    }

    async function startScanner() {
        if (!('BarcodeDetector' in window)) {
            scannerHint.textContent = 'This browser cannot scan with its own camera. Use your device’s camera app to scan the QR.';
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
                        const offer = pairing.readOffer(scanned);
                        if (offer && offer.expiresAt > Date.now()) {
                            incomingOffer = offer;
                            stopScanner();
                            connectToOffer();
                            return;
                        }
                        scannerHint.textContent = 'That QR code is invalid or expired.';
                    }
                } catch (error) {
                    console.warn('QR scan failed', error);
                }
                scanFrame = requestAnimationFrame(scan);
            };
            scanFrame = requestAnimationFrame(scan);
        } catch (error) {
            scannerHint.textContent = 'Could not open the camera. Allow camera access or scan with your device’s camera app.';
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

    function connectToOffer() {
        if (!incomingOffer || incomingOffer.expiresAt <= Date.now()) {
            showNotification('This QR code has expired. Scan a fresh code.');
            return;
        }
        const targetId = incomingOffer.roomId;
        if (hostOffer && targetId === hostOffer.roomId) {
            showNotification('Cannot connect to your own device');
            return;
        }

        if (!isConnected) {
            showNotification('Not connected to server. Please wait...');
            return;
        }

        updateStatus('Joining Room...', false);
        pairSecret = incomingOffer.secret;
        
        // Unsubscribe from our old room, subscribe to the target room
        client.unsubscribe(activeTopic);
        activeTopic = `clipbridge/room_${targetId}`;
        
        client.subscribe(activeTopic, { qos: 1 }, (err) => {
            if (!err) {
                partnerConnected = false;
                updateStatus('Waiting for approval…', false);
                liveConnection.dataset.state = 'waiting';
                liveConnectionText.textContent = 'Waiting for host approval';
                sendHeartbeat('ping');
                showNotification('Pairing request sent. Approve it on the other device.');
            } else {
                showNotification('Failed to join room. Please try again.');
                updateStatus('Failed to join', false);
                // Re-subscribe to own room
                activeTopic = `clipbridge/room_${myDeviceId}`;
                pairSecret = hostOffer.secret;
                client.subscribe(activeTopic);
            }
        });
    }

    // Copy ID button
    copyIdBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(displayCodeFor(hostOffer)).then(() => {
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
            sendHeartbeat('disconnect');
        }
        
        stopHeartbeat();
        stopClipboardCheck();
        partnerConnected = false;
        
        // Switch back to our own room
        client.unsubscribe(activeTopic);
        activeTopic = `clipbridge/room_${myDeviceId}`;
        pairSecret = hostOffer.secret;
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
            sendSecurePacket({
                sender: myClientId,
                type: type
            });
        }
    }

    async function sendSecurePacket(data, callback) {
        try {
            if (!pairSecret || !client || !client.connected || !activeTopic) throw new Error('Secure pairing is not active.');
            const envelope = await pairing.encrypt(pairSecret, data);
            client.publish(activeTopic, JSON.stringify(envelope), { qos: 1 }, callback || (() => {}));
        } catch (error) {
            if (callback) callback(error);
            else console.error('Secure message failed:', error);
        }
    }

    function contentToBytes(content) {
        if (content.type === 'text') return new TextEncoder().encode(content.data);
        const encoded = content.data.split(',')[1] || '';
        const raw = atob(encoded);
        return Uint8Array.from(raw, character => character.charCodeAt(0));
    }

    async function restoreTransfer(metadata, chunks) {
        const decodedChunks = chunks.map(chunk => Uint8Array.from(atob(chunk), character => character.charCodeAt(0)));
        const totalLength = decodedChunks.reduce((sum, chunk) => sum + chunk.length, 0);
        if (totalLength !== metadata.size || totalLength > MAX_TRANSFER_BYTES) throw new Error('Transfer size did not match its manifest.');
        const bytes = new Uint8Array(totalLength);
        let position = 0;
        for (const chunk of decodedChunks) {
            bytes.set(chunk, position);
            position += chunk.length;
        }
        if (metadata.type === 'text') return { ...metadata, data: new TextDecoder().decode(bytes) };
        let binaryString = '';
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
            binaryString += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        }
        return { ...metadata, data: `data:${metadata.mimeType || 'application/octet-stream'};base64,${btoa(binaryString)}` };
    }

    function publishSecure(data) {
        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Relay publish timed out')), 15000);
            sendSecurePacket(data, error => {
                clearTimeout(timeout);
                if (error) reject(error);
                else resolve();
            });
        });
    }

    async function transmitTransfer(content, item) {
        const transferId = item.transferId || crypto.randomUUID();
        item.transferId = transferId;
        item.acknowledgedChunks = item.acknowledgedChunks || [];
        const bytes = contentToBytes(content);
        const chunks = [];
        for (let offset = 0; offset < bytes.length; offset += TRANSFER_CHUNK_BYTES) {
            const chunk = bytes.subarray(offset, offset + TRANSFER_CHUNK_BYTES);
            let binary = '';
            chunk.forEach(byte => { binary += String.fromCharCode(byte); });
            chunks.push(btoa(binary));
        }
        const metadata = { type: content.type, mimeType: content.mimeType || null, name: content.name || null, size: bytes.length };
        let finishAck;
        let failAck;
        const ack = new Promise((resolve, reject) => { finishAck = resolve; failAck = reject; });
        let ackTimeout;
        pendingTransfers.set(transferId, {
            item,
            resolve: result => { clearTimeout(ackTimeout); finishAck(result); }
        });

        try {
            await publishSecure({ sender: myClientId, type: 'transfer-start', transferId, metadata, size: bytes.length, chunkCount: chunks.length });
            for (let index = 0; index < chunks.length; index++) {
                if (item.acknowledgedChunks.includes(index)) continue;
                let delivered = false;
                for (let attempt = 0; attempt < 3 && !delivered; attempt++) {
                    const key = `${transferId}:${index}`;
                    const chunkAck = new Promise((resolve, reject) => {
                        const timeout = setTimeout(() => {
                            pendingChunkAcks.delete(key);
                            reject(new Error('Chunk acknowledgement timed out'));
                        }, 10000);
                        pendingChunkAcks.set(key, {
                            resolve: () => { clearTimeout(timeout); resolve(); },
                            cancel: () => { clearTimeout(timeout); resolve(); }
                        });
                    });
                    try {
                        await publishSecure({ sender: myClientId, type: 'transfer-chunk', transferId, index, payload: chunks[index] });
                        await chunkAck;
                        item.acknowledgedChunks.push(index);
                        delivered = true;
                    } catch (error) {
                        const pending = pendingChunkAcks.get(key);
                        if (pending) pending.cancel();
                        pendingChunkAcks.delete(key);
                        if (attempt === 2) throw error;
                    }
                }
                item.progress = Math.round((item.acknowledgedChunks.length / Math.max(chunks.length, 1)) * 95);
                renderHistory();
            }
            ackTimeout = setTimeout(() => {
                pendingTransfers.delete(transferId);
                failAck(new Error('Receiver did not confirm the transfer'));
            }, 30000);
            await publishSecure({ sender: myClientId, type: 'transfer-end', transferId });
            await ack;
        } catch (error) {
            pendingTransfers.delete(transferId);
            item.status = 'failed';
            item.error = error.message;
            renderHistory();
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
            transmitTransfer(content, item);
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
                if (desktopBridge) {
                    await desktopBridge.saveReceivedFile({ data: content.data, name: content.name });
                    showNotification(`Saved ${content.name || 'file'} to Downloads/Clipbridge`);
                } else {
                    downloadFile(content.data, content.mimeType, content.name);
                }
                return true;
            }
            return true;
        } catch (err) {
            console.error('Failed to write to clipboard:', err);
            showNotification('Failed to write to clipboard. Check permissions.');
            return true;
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
            const progressHtml = item.status === 'sending'
                ? `<div class="transfer-progress" role="progressbar" aria-valuenow="${item.progress || 0}" aria-valuemin="0" aria-valuemax="100"><span style="width:${item.progress || 0}%"></span></div>`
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
                    ${progressHtml}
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

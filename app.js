document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const myPeerIdEl = document.getElementById('myPeerId');
    const copyIdBtn = document.getElementById('copyIdBtn');
    const qrcodeContainer = document.getElementById('qrcode');
    const targetPeerIdInput = document.getElementById('targetPeerId');
    const connectBtn = document.getElementById('connectBtn');
    
    const connectionPanel = document.getElementById('connectionPanel');
    const clipboardPanel = document.getElementById('clipboardPanel');
    
    const statusDot = document.getElementById('statusDot');
    const statusText = document.getElementById('statusText');
    
    const historyStack = document.getElementById('historyStack');
    const syncBtn = document.getElementById('syncBtn');
    const disconnectBtn = document.getElementById('disconnectBtn');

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

    // WebRTC State
    let peerConnection = null;
    let dataChannel = null;
    let signalingSocket = null;
    let myPeerId = '';
    let targetPeerId = '';
    let connectionMode = 'cloud'; // 'cloud' or 'local'

    // We need a unique client ID so we don't process our own messages
    const myClientId = 'client_' + Math.random().toString(16).substring(2, 10);

    // WebRTC Configuration
    const rtcConfig = {
        iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' }
        ]
    };

    function initLocalNetwork(signalingServerUrl) {
        connectionMode = 'local';
        updateStatus('Connecting to local network...', false);

        signalingSocket = new WebSocket(signalingServerUrl);

        signalingSocket.onopen = () => {
            console.log('Connected to signaling server');
        };

        signalingSocket.onmessage = async (event) => {
            const data = JSON.parse(event.data);

            if (data.type === 'id') {
                myPeerId = data.id;
                myPeerIdEl.textContent = myPeerId;
                setupHostUI();
                generateQRCode(signalingServerUrl.replace('ws://', 'http://') + '?peer=' + myPeerId);
            } else if (data.type === 'peers') {
                console.log('Available peers:', data.peers);
            } else if (data.type === 'signal') {
                await handleSignal(data.signal, data.from);
            } else if (data.type === 'offer') {
                await handleOffer(data.sdp, data.from);
            } else if (data.type === 'answer') {
                await handleAnswer(data.sdp);
            } else if (data.type === 'ice-candidate') {
                await handleIceCandidate(data.candidate);
            } else if (data.type === 'peer-disconnected') {
                if (data.peerId === targetPeerId) {
                    partnerConnected = false;
                    updateStatus('Peer disconnected', true);
                    showNotification('Peer has disconnected');
                    cleanupPeerConnection();
                }
            }
        };

        signalingSocket.onerror = (error) => {
            console.error('Signaling server error:', error);
            updateStatus('Failed to connect to signaling server', false);
        };

        signalingSocket.onclose = () => {
            console.log('Signaling server disconnected');
            if (partnerConnected) {
                partnerConnected = false;
                updateStatus('Connection lost', true);
            }
        };
    }

    async function createPeerConnection() {
        peerConnection = new RTCPeerConnection(rtcConfig);

        peerConnection.onicecandidate = (event) => {
            if (event.candidate) {
                signalingSocket.send(JSON.stringify({
                    type: 'ice-candidate',
                    target: targetPeerId,
                    candidate: event.candidate
                }));
            }
        };

        peerConnection.onconnectionstatechange = () => {
            console.log('Connection state:', peerConnection.connectionState);
            if (peerConnection.connectionState === 'connected') {
                partnerConnected = true;
                updateStatus('Connected via P2P!', true);
                connectionPanel.classList.add('hidden');
                clipboardPanel.classList.remove('hidden');
                startClipboardCheck();
                showNotification('P2P connection established!');
            } else if (peerConnection.connectionState === 'disconnected' || peerConnection.connectionState === 'failed') {
                partnerConnected = false;
                updateStatus('P2P connection lost', true);
                showNotification('P2P connection lost');
            }
        };

        // Create data channel for clipboard sync
        dataChannel = peerConnection.createDataChannel('clipboard', {
            ordered: true
        });

        dataChannel.onopen = () => {
            console.log('Data channel opened');
        };

        dataChannel.onmessage = (event) => {
            const data = JSON.parse(event.data);
            handleClipboardData(data);
        };

        dataChannel.onclose = () => {
            console.log('Data channel closed');
        };
    }

    async function handleSignal(signal, from) {
        if (!peerConnection) {
            await createPeerConnection();
        }
        targetPeerId = from;
    }

    async function handleOffer(sdp, from) {
        if (!peerConnection) {
            await createPeerConnection();
        }
        targetPeerId = from;

        peerConnection.ondatachannel = (event) => {
            dataChannel = event.channel;
            dataChannel.onmessage = (event) => {
                const data = JSON.parse(event.data);
                handleClipboardData(data);
            };
        };

        await peerConnection.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);

        signalingSocket.send(JSON.stringify({
            type: 'answer',
            target: from,
            sdp: peerConnection.localDescription
        }));
    }

    async function handleAnswer(sdp) {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(sdp));
    }

    async function handleIceCandidate(candidate) {
        await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    }

    async function connectToPeer(peerId) {
        targetPeerId = peerId;
        await createPeerConnection();

        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);

        signalingSocket.send(JSON.stringify({
            type: 'offer',
            target: peerId,
            sdp: peerConnection.localDescription
        }));
    }

    function handleClipboardData(data) {
        const content = {
            type: data.type || 'text',
            data: data.payload,
            mimeType: data.mimeType || null
        };
        addToHistory(content, 'received');
        writeToClipboard(content);
        showNotification(`Received ${content.type}`);
    }

    function cleanupPeerConnection() {
        if (dataChannel) {
            dataChannel.close();
            dataChannel = null;
        }
        if (peerConnection) {
            peerConnection.close();
            peerConnection = null;
        }
        stopClipboardCheck();
    }

    function initNetwork() {
        connectionMode = 'cloud';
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
                            if (data.type === 'heartbeat') {
                                sendHeartbeat('heartbeat');
                            }
                            return;
                        }

                        // If it's a disconnect notification
                        if (data.type === 'disconnect') {
                            partnerConnected = false;
                            updateStatus('Partner Disconnected', true);
                            showNotification('Partner has disconnected');
                            return;
                        }

                        // Otherwise it's clipboard content (text, image, or file)
                        if (data.payload) {
                            const content = {
                                type: data.type || 'text',
                                data: data.payload,
                                mimeType: data.mimeType || null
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
        new QRCode(qrcodeContainer, {
            text: connectUrl,
            width: 128,
            height: 128,
            colorDark: "#0f172a",
            colorLight: "#ffffff",
            correctLevel: QRCode.CorrectLevel.L
        });

        // Check if we were launched from a QR code scan
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.has('connect')) {
            const targetId = urlParams.get('connect');
            targetPeerIdInput.value = targetId;
            // Auto connect
            setTimeout(() => connectBtn.click(), 500);
        }
    }

    // Connect to another peer's room
    connectBtn.addEventListener('click', () => {
        const targetId = targetPeerIdInput.value.trim().toUpperCase();
        if (!targetId) {
            showNotification('Please enter a Device ID');
            return;
        }

        if (connectionMode === 'cloud') {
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
                    // Switch UI
                    connectionPanel.classList.add('hidden');
                    clipboardPanel.classList.remove('hidden');
                    startHeartbeat();
                    startClipboardCheck();

                    // Send a ping so the other side knows we joined
                    sendHeartbeat('ping');
                    showNotification('Connected to partner!');
                } else {
                    updateStatus('Failed to connect', false);
                    showNotification('Could not connect to partner device');
                }
            });
        } else {
            // Local WebRTC mode
            if (!signalingSocket || signalingSocket.readyState !== WebSocket.OPEN) {
                showNotification('Not connected to signaling server');
                return;
            }
            if (targetId === myPeerId) {
                showNotification('Cannot connect to your own device');
                return;
            }
            connectToPeer(targetId);
            updateStatus('Connecting to peer...', false);
        }
    });

    // Copy ID button
    copyIdBtn.addEventListener('click', () => {
        const idToCopy = connectionMode === 'cloud' ? myDeviceId : myPeerId;
        navigator.clipboard.writeText(idToCopy).then(() => {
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

    disconnectBtn.addEventListener('click', () => {
        if (connectionMode === 'cloud') {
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
        } else {
            // WebRTC disconnect
            cleanupPeerConnection();
            partnerConnected = false;
        }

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

    // Connection Mode Switching
    const cloudModeBtn = document.getElementById('cloudModeBtn');
    const localModeBtn = document.getElementById('localModeBtn');
    const localConfig = document.getElementById('localConfig');
    const signalingServerUrlInput = document.getElementById('signalingServerUrl');
    const startLocalBtn = document.getElementById('startLocalBtn');

    cloudModeBtn.addEventListener('click', () => {
        cloudModeBtn.classList.add('active');
        localModeBtn.classList.remove('active');
        localConfig.classList.add('hidden');
        connectionMode = 'cloud';
        updateStatus('Cloud mode selected', true);
    });

    localModeBtn.addEventListener('click', () => {
        localModeBtn.classList.add('active');
        cloudModeBtn.classList.remove('active');
        localConfig.classList.remove('hidden');
        connectionMode = 'local';
        updateStatus('Local mode selected', true);
    });

    startLocalBtn.addEventListener('click', () => {
        const signalingUrl = signalingServerUrlInput.value.trim();
        if (signalingUrl) {
            initLocalNetwork(signalingUrl);
        } else {
            showNotification('Please enter signaling server URL');
        }
    });

    // Clipboard Logic

    async function readClipboardContent() {
        try {
            const clipboardItems = await navigator.clipboard.read();
            for (const item of clipboardItems) {
                // Check for images
                const imageType = item.types.find(type => type.startsWith('image/'));
                if (imageType) {
                    const blob = await item.getType(imageType);
                    const base64 = await blobToBase64(blob);
                    return {
                        type: 'image',
                        data: base64,
                        mimeType: imageType
                    };
                }

                // Check for files
                const fileType = item.types.find(type => type === 'application/x-webkit-file-list');
                if (fileType) {
                    const files = await item.getType(fileType);
                    // File list is not directly accessible via clipboard in most browsers
                    // This is a browser limitation
                    return {
                        type: 'file',
                        data: 'File copying not supported in web browsers due to security restrictions'
                    };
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
                sendClipboardData(content);
                addToHistory(content, 'sent');
                showNotification(`${content.type.charAt(0).toUpperCase() + content.type.slice(1)} synced!`);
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
                    const content = await readClipboardContent();
                    if (content && (history.length === 0 || history[0].data !== content.data)) {
                        sendClipboardData(content);
                        addToHistory(content, 'sent');
                        lastClipboardContent = content.data;
                    }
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
                try {
                    const content = await readClipboardContent();
                    if (content && content.data !== lastClipboardContent) {
                        sendClipboardData(content);
                        addToHistory(content, 'sent');
                        lastClipboardContent = content.data;
                    }
                } catch (err) {
                    console.warn('Clipboard check failed:', err);
                }
            }
        }, 1000); // Check every second
    }

    // Check clipboard immediately when tab becomes visible
    document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'visible' && isConnected && partnerConnected && !clipboardPanel.classList.contains('hidden')) {
            try {
                const content = await readClipboardContent();
                if (content && content.data !== lastClipboardContent) {
                    sendClipboardData(content);
                    addToHistory(content, 'sent');
                    lastClipboardContent = content.data;
                }
            } catch (err) {
                console.warn('Clipboard check on visibility change failed:', err);
            }
        }
    });

    function stopClipboardCheck() {
        if (clipboardCheckInterval) {
            clearInterval(clipboardCheckInterval);
            clipboardCheckInterval = null;
        }
    }

    function sendClipboardData(content) {
        if (connectionMode === 'cloud') {
            if (isConnected && partnerConnected && activeTopic) {
                const payload = JSON.stringify({
                    sender: myClientId,
                    type: content.type,
                    payload: content.data,
                    mimeType: content.mimeType || null
                });
                client.publish(activeTopic, payload, { qos: 1 });
            } else {
                showNotification('Not connected to partner');
            }
        } else if (connectionMode === 'local') {
            if (dataChannel && dataChannel.readyState === 'open') {
                dataChannel.send(JSON.stringify({
                    type: content.type,
                    payload: content.data,
                    mimeType: content.mimeType || null
                }));
            } else {
                showNotification('Not connected to partner');
            }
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
                showNotification('File copying not supported in web browsers');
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

    function downloadImage(base64Data, mimeType) {
        const link = document.createElement('a');
        link.href = base64Data;
        link.download = `clipboard-image-${Date.now()}.${mimeType.split('/')[1] || 'png'}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showNotification('Image downloaded!');
    }

    // History Stack Logic
    function addToHistory(content, direction) {
        if (history.length > 0 && history[0].data === content.data) return;

        const item = {
            type: content.type,
            data: content.data,
            mimeType: content.mimeType || null,
            direction: direction,
            timestamp: new Date()
        };

        history.unshift(item);
        if (history.length > MAX_HISTORY) {
            history.pop();
        }
        renderHistory();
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
                        <span>📁 ${item.data}</span>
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

            const downloadBtnHtml = item.type === 'image'
                ? `<button class="icon-btn download-item-btn" title="Download image" data-index="${index}">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                   </button>`
                : '';

            el.innerHTML = `
                <div class="history-content">
                    ${contentHtml}
                    <div class="history-time">${dirIcon} • ${timeStr} ${typeBadge}</div>
                </div>
                <div class="history-actions">
                    <button class="icon-btn copy-item-btn" title="Copy to clipboard" data-index="${index}">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                    </button>
                    ${downloadBtnHtml}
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
                downloadImage(item.data, item.mimeType);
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

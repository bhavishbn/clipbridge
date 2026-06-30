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

                        // Otherwise it's clipboard text
                        if (data.payload) {
                            addToHistory(data.payload, 'received');
                            writeToClipboard(data.payload);
                            showNotification('Received clipboard content');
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

    // Clipboard Logic
    
    syncBtn.addEventListener('click', async () => {
        if (!isConnected || !partnerConnected) {
            showNotification('Not connected to any partner');
            return;
        }

        try {
            const text = await navigator.clipboard.readText();
            if (text) {
                sendClipboardData(text);
                addToHistory(text, 'sent');
                showNotification('Clipboard synced!');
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
                    const text = await navigator.clipboard.readText();
                    if (text && (history.length === 0 || history[0].text !== text)) {
                        sendClipboardData(text);
                        addToHistory(text, 'sent');
                        lastClipboardContent = text;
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
                    const text = await navigator.clipboard.readText();
                    if (text && text !== lastClipboardContent) {
                        sendClipboardData(text);
                        addToHistory(text, 'sent');
                        lastClipboardContent = text;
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
                const text = await navigator.clipboard.readText();
                if (text && text !== lastClipboardContent) {
                    sendClipboardData(text);
                    addToHistory(text, 'sent');
                    lastClipboardContent = text;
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

    function sendClipboardData(text) {
        if (isConnected && partnerConnected && activeTopic) {
            const payload = JSON.stringify({
                sender: myClientId,
                type: 'text',
                payload: text
            });
            client.publish(activeTopic, payload, { qos: 1 });
        } else {
            showNotification('Not connected to partner');
        }
    }

    async function writeToClipboard(text) {
        try {
            await navigator.clipboard.writeText(text);
        } catch (err) {
            console.error('Failed to write to clipboard:', err);
            showNotification('Failed to write to clipboard. Check permissions.');
        }
    }

    // History Stack Logic
    function addToHistory(text, direction) {
        if (history.length > 0 && history[0].text === text) return;

        const item = {
            text: text,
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

            const lines = item.text.split('\n');
            const lineCount = lines.length;
            const isLong = lineCount > 3 || item.text.length > 200;
            const isMultiline = lineCount > 1;

            // Create display text (truncated if long)
            let displayText = escapeHtml(item.text);
            let showExpandBtn = false;

            if (isLong) {
                const previewLines = lines.slice(0, 2).join('\n');
                displayText = escapeHtml(previewLines);
                if (item.text.length > 200) {
                    displayText = displayText.substring(0, 200) + '...';
                }
                showExpandBtn = true;
            }

            const lineCountBadge = isMultiline 
                ? `<span class="line-count-badge">${lineCount} lines</span>` 
                : '';

            el.innerHTML = `
                <div class="history-content">
                    <div class="history-text ${showExpandBtn ? 'truncated' : ''}" data-full-text="${escapeHtml(item.text)}">${displayText}</div>
                    <div class="history-time">${dirIcon} • ${timeStr} ${lineCountBadge}</div>
                    ${showExpandBtn ? `<button class="expand-btn" data-index="${index}">Show more</button>` : ''}
                </div>
                <div class="history-actions">
                    <button class="icon-btn copy-item-btn" title="Copy to clipboard" data-index="${index}">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                    </button>
                </div>
            `;
            historyStack.appendChild(el);
        });

        document.querySelectorAll('.copy-item-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = e.currentTarget.getAttribute('data-index');
                writeToClipboard(history[index].text);

                const svg = e.currentTarget.querySelector('svg');
                svg.innerHTML = '<polyline points="20 6 9 17 4 12"></polyline>';
                svg.setAttribute('stroke', 'var(--success)');
                setTimeout(() => {
                    svg.innerHTML = '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>';
                    svg.setAttribute('stroke', 'currentColor');
                }, 1000);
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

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
    let peer = null;
    let conn = null;
    let history = [];
    const MAX_HISTORY = 7;

    // Initialize PeerJS
    function initPeer() {
        // Create a random 5-character alphanumeric ID for simplicity
        const randomId = Math.random().toString(36).substring(2, 7).toUpperCase();
        
        peer = new Peer(`clipbridge-${randomId}`, {
            debug: 2,
            config: {
                'iceServers': [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' }
                ]
            }
        });

        peer.on('open', (id) => {
            myPeerIdEl.textContent = id;
            updateStatus('Waiting for connection...', false);
            
            // Generate QR Code containing the full URL with ID
            const connectUrl = `${window.location.origin}${window.location.pathname}?connect=${id}`;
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
        });

        // Handle incoming connection
        peer.on('connection', (connection) => {
            if (conn && conn.open) {
                // Reject if already connected
                connection.close();
                return;
            }
            conn = connection;
            setupConnectionHandlers();
        });

        peer.on('error', (err) => {
            console.error('Peer error:', err);
            updateStatus(`Error: ${err.type}`, false);
        });
    }

    // Connect to another peer
    connectBtn.addEventListener('click', () => {
        const targetId = targetPeerIdInput.value.trim();
        if (!targetId) return;

        updateStatus('Connecting...', false);
        conn = peer.connect(targetId);
        setupConnectionHandlers();
    });

    // Setup Data Connection Handlers
    function setupConnectionHandlers() {
        const onOpen = () => {
            updateStatus('Connected', true);
            connectionPanel.classList.add('hidden');
            clipboardPanel.classList.remove('hidden');
        };

        if (conn.open) {
            onOpen();
        } else {
            conn.on('open', onOpen);
        }

        conn.on('data', (data) => {
            if (data.type === 'text') {
                addToHistory(data.payload, 'received');
                writeToClipboard(data.payload);
            }
        });

        conn.on('error', (err) => {
            console.error('Connection error:', err);
            updateStatus(`Error: ${err.message || 'Connection failed'}`, false);
            alert(`Connection error: ${err.message || 'Failed to connect peer'}`);
        });

        conn.on('close', () => {
            resetConnection();
        });
    }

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

    function resetConnection() {
        conn = null;
        updateStatus('Waiting for connection...', false);
        connectionPanel.classList.remove('hidden');
        clipboardPanel.classList.add('hidden');
        history = [];
        renderHistory();
    }

    disconnectBtn.addEventListener('click', () => {
        if (conn) {
            conn.close();
        }
        resetConnection();
    });

    // Clipboard Logic
    
    // 1. Manual push button
    syncBtn.addEventListener('click', async () => {
        try {
            const text = await navigator.clipboard.readText();
            if (text) {
                sendClipboardData(text);
                addToHistory(text, 'sent');
            } else {
                alert("Clipboard is empty or contains non-text data.");
            }
        } catch (err) {
            console.error('Failed to read clipboard contents: ', err);
            alert("Could not read clipboard. The browser may block this without a secure context, or permission was denied.");
        }
    });

    // 2. Listen to natural copy events
    document.addEventListener('copy', () => {
        // Give the OS a moment to update the clipboard, then read and send
        setTimeout(async () => {
            try {
                if (conn && conn.open) {
                    const text = await navigator.clipboard.readText();
                    if (text && (history.length === 0 || history[0].text !== text)) {
                        sendClipboardData(text);
                        addToHistory(text, 'sent');
                    }
                }
            } catch (err) {
                console.warn('Auto-sync failed. Use manual push button.', err);
            }
        }, 100);
    });

    function sendClipboardData(text) {
        if (conn && conn.open) {
            conn.send({ type: 'text', payload: text });
        }
    }

    async function writeToClipboard(text) {
        try {
            await navigator.clipboard.writeText(text);
            console.log('Successfully wrote to clipboard');
        } catch (err) {
            console.error('Failed to write to clipboard:', err);
            // Some browsers require the document to be focused to write to clipboard
        }
    }

    // History Stack Logic
    function addToHistory(text, direction) {
        // Don't add duplicate of most recent
        if (history.length > 0 && history[0].text === text) return;

        const item = {
            text: text,
            direction: direction, // 'sent' or 'received'
            timestamp: new Date()
        };

        history.unshift(item); // Add to beginning
        if (history.length > MAX_HISTORY) {
            history.pop(); // Remove oldest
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

            el.innerHTML = `
                <div class="history-content">
                    <div style="font-weight: 500; color: var(--text-main); margin-bottom: 4px;">${escapeHtml(item.text)}</div>
                    <div class="history-time">${dirIcon} • ${timeStr}</div>
                </div>
                <div class="history-actions">
                    <button class="icon-btn copy-item-btn" title="Copy to clipboard" data-index="${index}">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                    </button>
                </div>
            `;
            historyStack.appendChild(el);
        });

        // Add event listeners to history copy buttons
        document.querySelectorAll('.copy-item-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const index = e.currentTarget.getAttribute('data-index');
                const textToCopy = history[index].text;
                writeToClipboard(textToCopy);
                
                // Visual feedback
                const svg = e.currentTarget.querySelector('svg');
                svg.innerHTML = '<polyline points="20 6 9 17 4 12"></polyline>';
                svg.setAttribute('stroke', 'var(--success)');
                setTimeout(() => {
                    svg.innerHTML = '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>';
                    svg.setAttribute('stroke', 'currentColor');
                }, 1000);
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
    initPeer();
});

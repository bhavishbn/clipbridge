const WebSocket = require('ws');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');

// Get local IP address
function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
}

const PORT = 3000;
const localIP = getLocalIP();

// Create HTTP server for serving static files
const server = http.createServer((req, res) => {
    // Serve index.html
    if (req.url === '/' || req.url === '/index.html') {
        const indexPath = path.join(__dirname, 'index.html');
        if (fs.existsSync(indexPath)) {
            res.writeHead(200, { 'Content-Type': 'text/html' });
            // Add signaling server URL to the page
            let html = fs.readFileSync(indexPath, 'utf8');
            html = html.replace('</body>', `<script>window.SIGNALING_SERVER_URL = 'ws://${localIP}:${PORT}';</script></body>`);
            res.end(html);
        } else {
            res.writeHead(404);
            res.end('index.html not found');
        }
    } else if (req.url === '/styles.css') {
        const cssPath = path.join(__dirname, 'styles.css');
        if (fs.existsSync(cssPath)) {
            res.writeHead(200, { 'Content-Type': 'text/css' });
            res.end(fs.readFileSync(cssPath));
        } else {
            res.writeHead(404);
            res.end('styles.css not found');
        }
    } else if (req.url === '/app.js') {
        const jsPath = path.join(__dirname, 'app.js');
        if (fs.existsSync(jsPath)) {
            res.writeHead(200, { 'Content-Type': 'application/javascript' });
            res.end(fs.readFileSync(jsPath));
        } else {
            res.writeHead(404);
            res.end('app.js not found');
        }
    } else if (req.url === '/manifest.json') {
        const manifestPath = path.join(__dirname, 'manifest.json');
        if (fs.existsSync(manifestPath)) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(fs.readFileSync(manifestPath));
        } else {
            res.writeHead(404);
            res.end('manifest.json not found');
        }
    } else {
        res.writeHead(404);
        res.end('Not found');
    }
});

// Create WebSocket server for signaling
const wss = new WebSocket.Server({ server });

// Store connected peers
const peers = new Map();

wss.on('connection', (ws) => {
    const peerId = Math.random().toString(36).substring(2, 9);
    peers.set(peerId, ws);

    console.log(`Peer connected: ${peerId}`);

    // Send peer ID to the connected peer
    ws.send(JSON.stringify({ type: 'id', id: peerId }));

    // Send list of available peers
    const peerList = Array.from(peers.keys()).filter(id => id !== peerId);
    ws.send(JSON.stringify({ type: 'peers', peers: peerList }));

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);

            if (data.type === 'signal') {
                // Relay signaling data to target peer
                const targetPeer = peers.get(data.target);
                if (targetPeer && targetPeer.readyState === WebSocket.OPEN) {
                    targetPeer.send(JSON.stringify({
                        type: 'signal',
                        from: peerId,
                        signal: data.signal
                    }));
                }
            } else if (data.type === 'offer' || data.type === 'answer') {
                // Relay WebRTC offer/answer
                const targetPeer = peers.get(data.target);
                if (targetPeer && targetPeer.readyState === WebSocket.OPEN) {
                    targetPeer.send(JSON.stringify({
                        type: data.type,
                        from: peerId,
                        sdp: data.sdp
                    }));
                }
            } else if (data.type === 'ice-candidate') {
                // Relay ICE candidates
                const targetPeer = peers.get(data.target);
                if (targetPeer && targetPeer.readyState === WebSocket.OPEN) {
                    targetPeer.send(JSON.stringify({
                        type: 'ice-candidate',
                        from: peerId,
                        candidate: data.candidate
                    }));
                }
            }
        } catch (error) {
            console.error('Error processing message:', error);
        }
    });

    ws.on('close', () => {
        console.log(`Peer disconnected: ${peerId}`);
        peers.delete(peerId);

        // Notify other peers about disconnection
        peers.forEach((peer, id) => {
            if (peer.readyState === WebSocket.OPEN) {
                peer.send(JSON.stringify({ type: 'peer-disconnected', peerId }));
            }
        });
    });

    ws.on('error', (error) => {
        console.error(`WebSocket error for peer ${peerId}:`, error);
        peers.delete(peerId);
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log('='.repeat(50));
    console.log('Clipbridge Signaling Server');
    console.log('='.repeat(50));
    console.log(`Server running on: http://${localIP}:${PORT}`);
    console.log(`WebSocket endpoint: ws://${localIP}:${PORT}`);
    console.log('');
    console.log('To use Clipbridge:');
    console.log('1. Open http://' + localIP + ':' + PORT + ' in your browser');
    console.log('2. Scan the QR code on your phone');
    console.log('3. Both devices must be on the same WiFi network');
    console.log('='.repeat(50));
});

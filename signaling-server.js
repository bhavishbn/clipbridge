const WebSocket = require('ws');
const http = require('http');
const os = require('os');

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
    // Simple file serving - in production, use a proper static file server
    if (req.url === '/' || req.url === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Clipbridge Signaling Server</title>
            </head>
            <body>
                <h1>Clipbridge Signaling Server Running</h1>
                <p>Local IP: ${localIP}:${PORT}</p>
                <p>WebSocket endpoint: ws://${localIP}:${PORT}</p>
                <p>This server enables offline P2P clipboard sync between devices on the same network.</p>
            </body>
            </html>
        `);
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
    console.log('To use offline P2P mode:');
    console.log('1. Keep this server running');
    console.log('2. Open Clipbridge on your device');
    console.log('3. Enter the local IP: ' + localIP);
    console.log('4. Connect devices on the same WiFi network');
    console.log('='.repeat(50));
});

const http = require('http');
const { Server } = require('socket.io');
const aedes = require('aedes');
const net = require('net');
const ws = require('websocket-stream');
const fs = require('fs');
const path = require('path');

// Create Aedes MQTT broker
const aedesServer = aedes();
const port = 1883;
const wsPort = 8084;

// TCP server for MQTT
const mqttServer = net.createServer(aedesServer.handle);
mqttServer.listen(port, () => {
    console.log(`Local MQTT broker running on port ${port}`);
});

// WebSocket server for MQTT over WebSockets
const httpServer = http.createServer((req, res) => {
    res.writeHead(200);
    res.end('Local MQTT Broker WebSocket Server');
});

const wsServer = ws.createServer({ server: httpServer }, aedesServer.handle);
wsServer.listen(wsPort, () => {
    console.log(`Local MQTT WebSocket server running on port ${wsPort}`);
});

// Get local IP address
function getLocalIP() {
    const interfaces = require('os').networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
}

const localIP = getLocalIP();
console.log(`\n========================================`);
console.log(`Local MQTT Broker Started`);
console.log(`========================================`);
console.log(`TCP Port: ${port}`);
console.log(`WebSocket Port: ${wsPort}`);
console.log(`Local IP: ${localIP}`);
console.log(`\nTo connect devices:`);
console.log(`1. Make sure all devices are on the same WiFi`);
console.log(`2. In Clipbridge, select "Local Network" mode`);
console.log(`3. Enter this IP: ${localIP}`);
console.log(`4. Port: ${wsPort}`);
console.log(`========================================\n`);

// Handle client connections
aedesServer.on('client', (client) => {
    console.log(`Client connected: ${client.id}`);
});

aedesServer.on('clientDisconnect', (client) => {
    console.log(`Client disconnected: ${client.id}`);
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\nShutting down local MQTT broker...');
    mqttServer.close();
    wsServer.close();
    aedesServer.close();
    process.exit(0);
});

const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = 8443;
const HOST = '0.0.0.0';

// Generate self-signed certificate on the fly
const { execSync } = require('child_process');

function generateCertificate() {
    const certDir = path.join(__dirname, '.cert');
    const keyPath = path.join(certDir, 'key.pem');
    const certPath = path.join(certDir, 'cert.pem');

    if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
        return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
    }

    // Create cert directory if it doesn't exist
    if (!fs.existsSync(certDir)) {
        fs.mkdirSync(certDir);
    }

    console.log('Generating self-signed certificate...');
    
    try {
        // Try using OpenSSL if available
        execSync(
            `openssl req -x509 -newkey rsa:4096 -keyout "${keyPath}" -out "${certPath}" -days 365 -nodes -subj "/CN=localhost"`,
            { stdio: 'inherit' }
        );
    } catch (err) {
        console.error('Failed to generate certificate with OpenSSL');
        console.error('Please install OpenSSL or use an alternative method');
        process.exit(1);
    }

    return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
}

const options = generateCertificate();

// MIME types
const mimeTypes = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

const server = https.createServer(options, (req, res) => {
    let filePath = path.join(__dirname, req.url === '/' ? 'index.html' : req.url);

    // Security headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    fs.readFile(filePath, (err, data) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 - File Not Found</h1>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end('Server Error');
            }
            return;
        }

        const ext = path.extname(filePath);
        const contentType = mimeTypes[ext] || 'application/octet-stream';

        res.writeHead(200, { 'Content-Type': contentType });
        res.end(data, 'utf-8');
    });
});

server.listen(PORT, HOST, () => {
    console.log('========================================');
    console.log('  Clipbridge HTTPS Server Started');
    console.log('========================================');
    console.log('');
    console.log(`Server running at: https://localhost:${PORT}`);
    console.log('');
    console.log('IMPORTANT:');
    console.log('  1. Open https://localhost:' + PORT + ' in your browser');
    console.log('  2. Accept the security warning (self-signed cert)');
    console.log('  3. Clipboard sync will now work on this device');
    console.log('');
    console.log('For mobile devices:');
    console.log('  - Use ngrok: ngrok http 8443');
    console.log('  - Or use your local IP (may need to trust cert on mobile)');
    console.log('========================================');
    console.log('');
    console.log('Press Ctrl+C to stop the server');
});

// Handle graceful shutdown
process.on('SIGINT', () => {
    console.log('\nShutting down server...');
    server.close(() => {
        console.log('Server closed');
        process.exit(0);
    });
});

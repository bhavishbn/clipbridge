const https = require('https');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PORT = 8443;
const HOST = '0.0.0.0';

const PUBLIC_FILES = new Map([
    ['/', 'index.html'],
    ['/index.html', 'index.html'],
    ['/styles.css', 'styles.css'],
    ['/app.js', 'app.js'],
    ['/security.js', 'security.js'],
    ['/src/crypto.js', 'src/crypto.js'],
    ['/src/network.js', 'src/network.js'],
    ['/src/clipboard.js', 'src/clipboard.js'],
    ['/src/scanner.js', 'src/scanner.js'],
    ['/src/ui.js', 'src/ui.js'],
    ['/sw.js', 'sw.js'],
    ['/manifest.json', 'manifest.json'],
    ['/assets/icon.svg', 'assets/icon.svg'],
    ['/assets/icon-192.png', 'assets/icon-192.png'],
    ['/assets/icon-512.png', 'assets/icon-512.png'],
    ['/assets/icon-maskable-512.png', 'assets/icon-maskable-512.png'],
    ['/vendor/mqtt.min.js', 'vendor/mqtt.min.js'],
    ['/vendor/qrcode.min.js', 'vendor/qrcode.min.js'],
    ['/vendor/jsQR.js', 'vendor/jsQR.js']
]);

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

const CSP_HEADER = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' wss: ws://localhost:* ws://127.0.0.1:*",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
].join('; ');

function setSecurityHeaders(res) {
    res.setHeader('Content-Security-Policy', CSP_HEADER);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
}

function generateCertificate(rootDir = __dirname) {
    const certDir = path.join(rootDir, '.cert');
    const keyPath = path.join(certDir, 'key.pem');
    const certPath = path.join(certDir, 'cert.pem');

    if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
        return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
    }

    if (!fs.existsSync(certDir)) {
        fs.mkdirSync(certDir, { recursive: true, mode: 0o700 });
    }

    console.log('Generating self-signed certificate...');

    try {
        execFileSync(
            'openssl',
            [
                'req',
                '-x509',
                '-newkey',
                'rsa:4096',
                '-keyout',
                keyPath,
                '-out',
                certPath,
                '-days',
                '365',
                '-nodes',
                '-subj',
                '/CN=localhost'
            ],
            { stdio: 'inherit' }
        );
    } catch (_err) {
        console.error('Failed to generate certificate with OpenSSL');
        console.error('Please install OpenSSL or use an alternative method');
        process.exit(1);
    }

    return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
}

function createRequestHandler(rootDir = __dirname) {
    const safeRoot = path.resolve(rootDir);

    return (req, res) => {
        setSecurityHeaders(res);

        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, {
                'Content-Type': 'text/plain; charset=utf-8',
                Allow: 'GET, HEAD'
            });
            res.end('Method Not Allowed');
            return;
        }

        let rawPathname;
        let pathname;
        try {
            const parsed = new URL(req.url || '/', 'https://localhost');
            rawPathname = (req.url || '/').split('?')[0].split('#')[0];
            pathname = decodeURIComponent(parsed.pathname);
        } catch (_err) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Bad Request');
            return;
        }

        if (
            rawPathname.includes('..') ||
            rawPathname.includes('\\') ||
            /%2e/i.test(rawPathname) ||
            /%5c/i.test(rawPathname)
        ) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h1>404 - File Not Found</h1>');
            return;
        }

        const relativeFile = PUBLIC_FILES.get(pathname);
        if (!relativeFile) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h1>404 - File Not Found</h1>');
            return;
        }

        const resolvedPath = path.resolve(safeRoot, relativeFile);
        if (!resolvedPath.startsWith(safeRoot + path.sep)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Forbidden');
            return;
        }

        fs.readFile(resolvedPath, (err, data) => {
            if (err) {
                if (err.code === 'ENOENT') {
                    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
                    res.end('<h1>404 - File Not Found</h1>');
                } else {
                    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
                    res.end('Server Error');
                }
                return;
            }

            const ext = path.extname(resolvedPath).toLowerCase();
            const contentType = MIME_TYPES[ext] || 'application/octet-stream';
            res.writeHead(200, { 'Content-Type': contentType });
            if (req.method === 'HEAD') {
                res.end();
            } else {
                res.end(data);
            }
        });
    };
}

function startServer() {
    const options = generateCertificate(__dirname);
    const server = https.createServer(options, createRequestHandler(__dirname));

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

    process.on('SIGINT', () => {
        console.log('\nShutting down server...');
        server.close(() => {
            console.log('Server closed');
            process.exit(0);
        });
    });

    return server;
}

if (require.main === module) {
    startServer();
}

module.exports = {
    PUBLIC_FILES,
    createRequestHandler,
    startServer
};

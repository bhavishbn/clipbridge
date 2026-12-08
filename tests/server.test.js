'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { createRequestHandler, PUBLIC_FILES } = require('../server.js');

const ROOT_DIR = path.resolve(__dirname, '..');

function withServer(fn) {
    return new Promise((resolve, reject) => {
        const server = http.createServer(createRequestHandler(ROOT_DIR));
        server.listen(0, '127.0.0.1', async () => {
            const { port } = server.address();
            try {
                await fn(`http://127.0.0.1:${port}`, port);
                resolve();
            } catch (err) {
                reject(err);
            } finally {
                server.close();
            }
        });
    });
}

function rawHttpGet(port, rawPath) {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1',
                port,
                method: 'GET',
                path: rawPath
            },
            (res) => {
                let body = '';
                res.on('data', (chunk) => {
                    body += chunk;
                });
                res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
            }
        );
        req.on('error', reject);
        req.end();
    });
}

test('server serves allowlisted public files with strict security headers and no wildcard CORS', async () => {
    await withServer(async (baseUrl) => {
        for (const urlPath of PUBLIC_FILES.keys()) {
            const res = await fetch(`${baseUrl}${urlPath}`);
            assert.equal(res.status, 200, `Expected 200 for ${urlPath}`);
            assert.equal(res.headers.get('access-control-allow-origin'), null);
            assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
            assert.equal(res.headers.get('x-frame-options'), 'DENY');
            assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
            const csp = res.headers.get('content-security-policy');
            assert.ok(csp && csp.includes("script-src 'self'"), 'Expected CSP script-src self');
            assert.equal(csp.includes('unsafe-inline'), false);
            assert.equal(csp.includes('unsafe-eval'), false);
        }
    });
});

test('server blocks path traversal, .cert/, source files, dotfiles, and non-GET methods', async () => {
    await withServer(async (baseUrl, port) => {
        const forbiddenPaths = [
            '/.cert/key.pem',
            '/.cert/cert.pem',
            '/server.js',
            '/start-server.ps1',
            '/.git/HEAD',
            '/electron/main.js',
            '/tests/security.test.js',
            '/../server.js',
            '/%2e%2e/.cert/key.pem',
            '/%2e%2e/index.html',
            '/foo/../index.html',
            '/..%2fserver.js',
            '/package.json'
        ];

        for (const p of forbiddenPaths) {
            const res = await rawHttpGet(port, p);
            assert.ok(
                res.status === 404 || res.status === 400 || res.status === 403,
                `Expected blocked status for ${p}, got ${res.status}`
            );
            assert.equal(res.headers['access-control-allow-origin'], undefined);
        }

        const postRes = await fetch(`${baseUrl}/index.html`, { method: 'POST', body: 'test' });
        assert.equal(postRes.status, 405);
    });
});

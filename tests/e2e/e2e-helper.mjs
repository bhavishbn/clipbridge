import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');
const { createRequestHandler } = require(path.join(ROOT_DIR, 'server.js'));

export function findChromeExecutable() {
    if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
        return process.env.CHROME_PATH;
    }
    try {
        const pwPath = chromium.executablePath();
        if (pwPath && fs.existsSync(pwPath)) {
            return pwPath;
        }
    } catch (_err) {}

    const candidates = [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }
    throw new Error(
        'Could not find Chrome/Chromium executable. Set CHROME_PATH or run npx playwright install chromium.'
    );
}

export class CdpClient {
    constructor(wsUrl) {
        this.ws = new WebSocket(wsUrl);
        this.nextId = 1;
        this.pending = new Map();
        this.listeners = [];
        this.ready = new Promise((resolve, reject) => {
            this.ws.addEventListener('open', resolve, { once: true });
            this.ws.addEventListener('error', reject, { once: true });
        });
        this.ws.addEventListener('message', (ev) => {
            const msg = JSON.parse(ev.data);
            if (msg.id && this.pending.has(msg.id)) {
                const { resolve, reject } = this.pending.get(msg.id);
                this.pending.delete(msg.id);
                if (msg.error) reject(new Error(msg.error.message));
                else resolve(msg.result);
            } else {
                for (const fn of this.listeners) fn(msg);
            }
        });
    }

    send(method, params = {}, sessionId) {
        const id = this.nextId++;
        const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify(payload));
        });
    }

    onEvent(fn) {
        this.listeners.push(fn);
    }

    close() {
        this.ws.close();
    }
}

export async function evalJs(cdp, sessionId, expression) {
    const res = await cdp.send(
        'Runtime.evaluate',
        {
            expression,
            awaitPromise: true,
            returnByValue: true
        },
        sessionId
    );
    if (res.exceptionDetails) {
        throw new Error('Page eval exception: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
}

export async function waitFor(fn, timeoutMs = 20000, label = 'condition') {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const val = await fn();
        if (val) return val;
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Timed out waiting for ${label}`);
}

export async function startStaticServer(subpathPrefix = '') {
    const baseHandler = createRequestHandler(ROOT_DIR);
    const server = http.createServer(
        subpathPrefix
            ? (req, res) => {
                  if (req.url === subpathPrefix || req.url.startsWith(`${subpathPrefix}/`)) {
                      const stripped = req.url.slice(subpathPrefix.length) || '/';
                      req.url = stripped;
                      return baseHandler(req, res);
                  }
                  res.writeHead(404);
                  res.end('Not Found');
              }
            : baseHandler
    );
    await new Promise((res) => server.listen(0, '127.0.0.1', res));
    const { port } = server.address();
    const baseUrl = subpathPrefix ? `http://127.0.0.1:${port}${subpathPrefix}/` : `http://127.0.0.1:${port}/`;
    return { server, port, baseUrl };
}

export async function launchHeadlessChrome(prefix = 'clipbridge-e2e-') {
    const chromePath = findChromeExecutable();
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    const args = [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1280,900',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`
    ];
    if (process.platform === 'linux') {
        args.push('--no-sandbox');
    }

    const chrome = spawn(chromePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const wsEndpoint = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Chrome DevTools WS timeout')), 15000);
        let errBuf = '';
        chrome.stderr.on('data', (chunk) => {
            errBuf += chunk.toString();
            const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(errBuf);
            if (m) {
                clearTimeout(timer);
                resolve(m[1]);
            }
        });
        chrome.once('exit', (code) => {
            clearTimeout(timer);
            reject(new Error(`Chrome exited early with code ${code}: ${errBuf}`));
        });
    });

    const cdp = new CdpClient(wsEndpoint);
    await cdp.ready;

    return {
        chrome,
        cdp,
        userDataDir,
        cleanup: () => {
            try {
                cdp.close();
            } catch (_e) {}
            try {
                chrome.kill('SIGKILL');
            } catch (_e) {}
            try {
                fs.rmSync(userDataDir, { recursive: true, force: true });
            } catch (_e) {}
        }
    };
}

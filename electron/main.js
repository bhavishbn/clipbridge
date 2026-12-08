const { app, BrowserWindow, clipboard, ipcMain, nativeImage, shell } = require('electron');
const crypto = require('crypto');
const path = require('path');
const { pathToFileURL } = require('url');

let mainWindow;
let clipboardTimer = null;
let lastClipboardText = '';
let lastClipboardImageHash = '';
let appFileUrl = '';

const MAX_CLIPBOARD_IMAGE_DATA_URL_LENGTH = 360 * 1024;
const ALLOWED_EXTERNAL_URLS = new Set([
    'https://github.com/Bhavish49/clipbridge/releases',
    'https://github.com/bhavishbn/clipbridge/releases'
]);

function hashBuffer(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}

function isAuthorizedSender(event) {
    try {
        const senderUrl = new URL(event.senderFrame.url);
        senderUrl.hash = '';
        senderUrl.search = '';
        return senderUrl.href === appFileUrl;
    } catch (_err) {
        return false;
    }
}

function readCurrentClipboardPayload() {
    const formats = clipboard.availableFormats();
    if (formats.some((f) => f.startsWith('image/'))) {
        const img = clipboard.readImage();
        if (img && !img.isEmpty()) {
            const png = img.toPNG();
            if (png.length > 0) {
                const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
                if (dataUrl.length > MAX_CLIPBOARD_IMAGE_DATA_URL_LENGTH) {
                    return {
                        type: 'image_oversized',
                        sizeBytes: png.length,
                        encodedLength: dataUrl.length,
                        hash: hashBuffer(png)
                    };
                }
                return {
                    type: 'image',
                    mimeType: 'image/png',
                    data: dataUrl,
                    hash: hashBuffer(png)
                };
            }
        }
    }

    const text = clipboard.readText();
    if (text && text.length > 0) {
        return {
            type: 'text',
            data: text
        };
    }
    return null;
}

function createWindow() {
    const webRoot = app.isPackaged ? __dirname : path.join(__dirname, '..');
    const appHtmlPath = path.join(webRoot, 'index.html');
    const iconPath = path.join(webRoot, 'assets', 'icon.png');
    appFileUrl = pathToFileURL(appHtmlPath).href;

    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 600,
        minHeight: 500,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false
        },
        icon: iconPath,
        title: 'Clipbridge - Encrypted P2P Clipboard Sync'
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (ALLOWED_EXTERNAL_URLS.has(url)) {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });

    mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
        try {
            const targetBase = new URL(targetUrl);
            targetBase.hash = '';
            targetBase.search = '';
            if (targetBase.href !== appFileUrl) {
                event.preventDefault();
            }
        } catch (_err) {
            event.preventDefault();
        }
    });

    mainWindow.loadFile(appHtmlPath);

    if (process.env.NODE_ENV === 'development') {
        mainWindow.webContents.openDevTools();
    }

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

function registerClipboardIpc() {
    ipcMain.handle('clipboard:read', (event) => {
        if (!isAuthorizedSender(event)) {
            throw new Error('Unauthorized IPC sender');
        }
        const payload = readCurrentClipboardPayload();
        if (!payload) return null;
        if (payload.type === 'text') {
            lastClipboardText = payload.data;
            return { type: 'text', data: payload.data };
        }
        if (payload.type === 'image') {
            lastClipboardImageHash = payload.hash;
            return { type: 'image', mimeType: payload.mimeType, data: payload.data };
        }
        if (payload.type === 'image_oversized') {
            lastClipboardImageHash = payload.hash;
            return { type: 'image_oversized', sizeBytes: payload.sizeBytes, encodedLength: payload.encodedLength };
        }
        return null;
    });

    ipcMain.handle('clipboard:write-text', (event, text) => {
        if (!isAuthorizedSender(event)) {
            throw new Error('Unauthorized IPC sender');
        }
        if (typeof text !== 'string') {
            throw new Error('Expected string text');
        }
        lastClipboardText = text;
        clipboard.writeText(text);
        return true;
    });

    ipcMain.handle('clipboard:write-image', (event, dataUrl) => {
        if (!isAuthorizedSender(event)) {
            throw new Error('Unauthorized IPC sender');
        }
        if (
            typeof dataUrl !== 'string' ||
            dataUrl.length > MAX_CLIPBOARD_IMAGE_DATA_URL_LENGTH ||
            !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)
        ) {
            throw new Error('Invalid image data URL');
        }
        const img = nativeImage.createFromDataURL(dataUrl);
        if (img.isEmpty()) {
            throw new Error('Failed to decode clipboard image');
        }
        const png = img.toPNG();
        lastClipboardImageHash = hashBuffer(png);
        clipboard.writeImage(img);
        return true;
    });
}

app.whenReady().then(() => {
    registerClipboardIpc();
    createWindow();

    // Seed baseline so startup clipboard is not emitted until user copies something new
    const initial = readCurrentClipboardPayload();
    if (initial && initial.type === 'text') {
        lastClipboardText = initial.data;
    } else if (initial && (initial.type === 'image' || initial.type === 'image_oversized')) {
        lastClipboardImageHash = initial.hash;
    }

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });

    clipboardTimer = setInterval(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const current = readCurrentClipboardPayload();
        if (!current) return;

        if (current.type === 'text') {
            if (current.data !== lastClipboardText) {
                lastClipboardText = current.data;
                mainWindow.webContents.send('clipboard-changed', {
                    type: 'text',
                    data: current.data
                });
            }
        } else if (current.type === 'image') {
            if (current.hash !== lastClipboardImageHash) {
                lastClipboardImageHash = current.hash;
                mainWindow.webContents.send('clipboard-changed', {
                    type: 'image',
                    mimeType: current.mimeType,
                    data: current.data
                });
            }
        } else if (current.type === 'image_oversized') {
            if (current.hash !== lastClipboardImageHash) {
                lastClipboardImageHash = current.hash;
                mainWindow.webContents.send('clipboard-changed', {
                    type: 'image_oversized',
                    sizeBytes: current.sizeBytes,
                    encodedLength: current.encodedLength
                });
            }
        }
    }, 1000);
});

app.on('window-all-closed', () => {
    if (clipboardTimer) {
        clearInterval(clipboardTimer);
        clipboardTimer = null;
    }
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

const { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, nativeImage, shell, Tray } = require('electron');
const crypto = require('crypto');
const path = require('path');
const { fileURLToPath } = require('url');

let mainWindow = null;
let tray = null;
let clipboardTimer = null;
let lastClipboardText = '';
let lastClipboardImageHash = '';
let appHtmlResolvedPath = '';
let isQuitting = false;
let currentPausedState = false;
let sendShortcutRegistered = false;
let showShortcutRegistered = false;

const SEND_SHORTCUT = 'CommandOrControl+Shift+Alt+C';
const SHOW_SHORTCUT = 'CommandOrControl+Shift+Alt+V';
const MAX_CLIPBOARD_IMAGE_DATA_URL_LENGTH = 360 * 1024;
const ALLOWED_EXTERNAL_URLS = new Set([
    'https://github.com/Bhavish49/clipbridge/releases',
    'https://github.com/bhavishbn/clipbridge/releases'
]);

function hashBuffer(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}

function isSameAppFileUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'file:') return false;
        const resolved = path.resolve(fileURLToPath(parsed));
        if (process.platform === 'win32') {
            return resolved.toLowerCase() === appHtmlResolvedPath.toLowerCase();
        }
        return resolved === appHtmlResolvedPath;
    } catch (_err) {
        return false;
    }
}

function isAuthorizedSender(event) {
    return Boolean(event && event.senderFrame && isSameAppFileUrl(event.senderFrame.url));
}

function isAutoLaunchSupported() {
    return process.platform === 'win32' || process.platform === 'darwin';
}

function getAutoLaunchEnabled() {
    if (!isAutoLaunchSupported()) return false;
    try {
        return Boolean(app.getLoginItemSettings().openAtLogin);
    } catch (_err) {
        return false;
    }
}

function setAutoLaunchEnabled(enabled) {
    if (!isAutoLaunchSupported()) return false;
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    rebuildTrayMenu();
    return getAutoLaunchEnabled();
}

function getDesktopSettings() {
    return {
        autoLaunchSupported: isAutoLaunchSupported(),
        openAtLogin: getAutoLaunchEnabled(),
        sendShortcut: SEND_SHORTCUT,
        showShortcut: SHOW_SHORTCUT,
        sendShortcutRegistered,
        showShortcutRegistered
    };
}

function showAndFocusWindow() {
    if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow();
        return;
    }
    if (mainWindow.isMinimized()) {
        mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
}

function rebuildTrayMenu() {
    if (!tray) return;
    const autoLaunchSupported = isAutoLaunchSupported();
    const menu = Menu.buildFromTemplate([
        {
            label: mainWindow && mainWindow.isVisible() ? 'Hide Clipbridge' : 'Show Clipbridge',
            click: () => {
                if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
                    mainWindow.hide();
                } else {
                    showAndFocusWindow();
                }
                rebuildTrayMenu();
            }
        },
        {
            label: 'Send Clipboard Now',
            click: () => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('desktop-action', 'send-clipboard');
                }
            }
        },
        {
            label: 'Pause Sync',
            type: 'checkbox',
            checked: currentPausedState,
            click: () => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('desktop-action', 'toggle-pause');
                }
            }
        },
        { type: 'separator' },
        {
            label: autoLaunchSupported ? 'Launch at Startup' : 'Launch at Startup (Win/Mac only)',
            type: 'checkbox',
            enabled: autoLaunchSupported,
            checked: getAutoLaunchEnabled(),
            click: (item) => {
                setAutoLaunchEnabled(item.checked);
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('desktop-action', 'settings-updated');
                }
            }
        },
        { type: 'separator' },
        {
            label: 'Quit Clipbridge',
            click: () => {
                isQuitting = true;
                app.quit();
            }
        }
    ]);
    tray.setContextMenu(menu);
}

function setupTray(iconPath) {
    if (tray) return;
    const rawIcon = nativeImage.createFromPath(iconPath);
    const trayIcon = rawIcon.isEmpty() ? rawIcon : rawIcon.resize({ width: 16, height: 16 });
    tray = new Tray(trayIcon);
    tray.setToolTip('Clipbridge - Encrypted Clipboard Sync');
    tray.on('click', () => {
        showAndFocusWindow();
        rebuildTrayMenu();
    });
    rebuildTrayMenu();
}

function registerGlobalShortcuts() {
    try {
        sendShortcutRegistered = globalShortcut.register(SEND_SHORTCUT, () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('desktop-action', 'send-clipboard');
            }
        });
    } catch (_err) {
        sendShortcutRegistered = false;
    }
    try {
        showShortcutRegistered = globalShortcut.register(SHOW_SHORTCUT, () => {
            showAndFocusWindow();
            rebuildTrayMenu();
        });
    } catch (_err) {
        showShortcutRegistered = false;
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
    appHtmlResolvedPath = path.resolve(appHtmlPath);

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
        if (!isSameAppFileUrl(targetUrl)) {
            event.preventDefault();
        }
    });

    mainWindow.loadFile(appHtmlPath);

    if (process.env.NODE_ENV === 'development') {
        mainWindow.webContents.openDevTools();
    }

    mainWindow.on('close', (event) => {
        if (!isQuitting && tray) {
            event.preventDefault();
            mainWindow.hide();
            rebuildTrayMenu();
        }
    });

    mainWindow.on('show', rebuildTrayMenu);
    mainWindow.on('hide', rebuildTrayMenu);

    mainWindow.on('closed', () => {
        mainWindow = null;
    });

    setupTray(iconPath);
}

function registerIpcHandlers() {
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

    ipcMain.handle('desktop:get-settings', (event) => {
        if (!isAuthorizedSender(event)) {
            throw new Error('Unauthorized IPC sender');
        }
        return getDesktopSettings();
    });

    ipcMain.handle('desktop:set-auto-launch', (event, enabled) => {
        if (!isAuthorizedSender(event)) {
            throw new Error('Unauthorized IPC sender');
        }
        setAutoLaunchEnabled(Boolean(enabled));
        return getDesktopSettings();
    });

    ipcMain.handle('desktop:set-paused', (event, paused) => {
        if (!isAuthorizedSender(event)) {
            throw new Error('Unauthorized IPC sender');
        }
        currentPausedState = Boolean(paused);
        rebuildTrayMenu();
        return true;
    });
}

app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();
    registerGlobalShortcuts();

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
        } else {
            showAndFocusWindow();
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

app.on('before-quit', () => {
    isQuitting = true;
});

app.on('will-quit', () => {
    if (clipboardTimer) {
        clearInterval(clipboardTimer);
        clipboardTimer = null;
    }
    globalShortcut.unregisterAll();
    if (tray) {
        tray.destroy();
        tray = null;
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !tray) {
        app.quit();
    }
});

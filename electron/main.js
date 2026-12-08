const { app, BrowserWindow, clipboard, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

let mainWindow;
let clipboardTimer = null;

const ALLOWED_EXTERNAL_URLS = new Set([
    'https://github.com/Bhavish49/clipbridge/releases',
    'https://github.com/bhavishbn/clipbridge/releases'
]);

function createWindow() {
    const appHtmlPath = path.join(__dirname, '../index.html');
    const appFileUrl = pathToFileURL(appHtmlPath).href;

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
        icon: path.join(__dirname, '../assets/icon.png'),
        title: 'Clipbridge - P2P Clipboard Sync'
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

app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });

    // Handle clipboard monitoring in background
    let lastClipboardContent = '';
    clipboardTimer = setInterval(() => {
        if (mainWindow && !mainWindow.isFocused()) {
            const currentContent = clipboard.readText();
            if (currentContent && currentContent !== lastClipboardContent) {
                lastClipboardContent = currentContent;
                mainWindow.webContents.send('clipboard-changed', currentContent);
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

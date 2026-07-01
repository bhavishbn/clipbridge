const { app, BrowserWindow, clipboard, globalShortcut } = require('electron');
const path = require('path');

let mainWindow;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 600,
        minHeight: 500,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            enableRemoteModule: true
        },
        icon: path.join(__dirname, '../assets/icon.png'),
        title: 'Clipbridge - P2P Clipboard Sync'
    });

    mainWindow.loadFile(path.join(__dirname, '../index.html'));

    // Open DevTools in development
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
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Handle clipboard monitoring in background
let lastClipboardContent = '';

setInterval(() => {
    if (mainWindow && !mainWindow.isFocused()) {
        const currentContent = clipboard.readText();
        if (currentContent && currentContent !== lastClipboardContent) {
            lastClipboardContent = currentContent;
            // Send to renderer process to sync
            mainWindow.webContents.send('clipboard-changed', currentContent);
        }
    }
}, 1000);

const { app, BrowserWindow, clipboard, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { fileURLToPath } = require('url');

let mainWindow;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 600,
        minHeight: 500,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            preload: path.join(__dirname, 'preload.js')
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
    ipcMain.handle('save-received-file', async (event, file) => {
        if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error('Untrusted file save request.');
        const encoded = String(file.data || '').split(',')[1] || '';
        if (Buffer.byteLength(encoded, 'base64') > 8 * 1024 * 1024) throw new Error('File exceeds the 8 MB limit.');
        const safeParts = String(file.name || 'shared-file').split(/[\\/]/).filter(part => part && part !== '.' && part !== '..');
        if (!safeParts.length) throw new Error('Invalid file name.');
        const destination = path.join(app.getPath('downloads'), 'Clipbridge', ...safeParts);
        const root = path.resolve(app.getPath('downloads'), 'Clipbridge');
        const relativeDestination = path.relative(root, destination);
        if (!relativeDestination || relativeDestination.startsWith('..') || path.isAbsolute(relativeDestination)) throw new Error('Invalid file path');
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, Buffer.from(String(file.data).split(',')[1] || '', 'base64'));
        return destination;
    });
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
let lastClipboardFilesSignature = '';

function readClipboardFilePaths() {
    const formats = clipboard.availableFormats();
    if (process.platform === 'win32') {
        const format = formats.find(item => /^(FileNameW|CF_HDROP)$/i.test(item));
        if (!format) return [];
        const data = clipboard.readBuffer(format);
        if (data.length < 20) return [];
        const offset = data.readUInt32LE(0);
        const wide = data.readUInt32LE(16) !== 0;
        const list = data.subarray(offset);
        const decoded = wide ? list.toString('utf16le') : list.toString('latin1');
        return decoded.split('\0').filter(value => value && path.isAbsolute(value));
    }

    const urlFormat = formats.find(item => /^(text\/uri-list|public\.file-url)$/i.test(item));
    if (!urlFormat) return [];
    return clipboard.read(urlFormat).split(/\r?\n/)
        .filter(line => line.startsWith('file://'))
        .map(line => {
            try { return fileURLToPath(line.trim()); } catch { return null; }
        }).filter(Boolean);
}

function collectFiles(paths, root = null, files = []) {
    for (const sourcePath of paths) {
        try {
            const stat = fs.statSync(sourcePath);
            if (stat.isDirectory()) {
                const nextRoot = root || sourcePath;
                collectFiles(fs.readdirSync(sourcePath).map(name => path.join(sourcePath, name)), nextRoot, files);
            } else if (stat.isFile()) {
                files.push({ path: sourcePath, name: root ? path.join(path.basename(root), path.relative(root, sourcePath)) : path.basename(sourcePath), size: stat.size, modified: stat.mtimeMs });
            }
        } catch (error) {
            console.warn('Could not read copied clipboard item:', error.message);
        }
    }
    return files;
}

setInterval(() => {
    if (mainWindow) {
        const paths = readClipboardFilePaths();
        if (paths.length) {
            const files = collectFiles(paths);
            const signature = files.map(file => `${file.path}:${file.size}:${file.modified}`).join('|');
            if (signature && signature !== lastClipboardFilesSignature) {
                lastClipboardFilesSignature = signature;
                const transfers = files.map(file => file.size > 8 * 1024 * 1024
                    ? { name: file.name, size: file.size, error: 'File exceeds the 8 MB transfer limit' }
                    : { name: file.name, size: file.size, data: `data:application/octet-stream;base64,${fs.readFileSync(file.path).toString('base64')}` });
                mainWindow.webContents.send('clipboard-files-changed', transfers);
            }
            return;
        }
        lastClipboardFilesSignature = '';
    }
    if (mainWindow && !mainWindow.isFocused()) {
        const currentContent = clipboard.readText();
        if (currentContent && currentContent !== lastClipboardContent) {
            lastClipboardContent = currentContent;
            // Send to renderer process to sync
            mainWindow.webContents.send('clipboard-changed', currentContent);
        }
    }
}, 1000);

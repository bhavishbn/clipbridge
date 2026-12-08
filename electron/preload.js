const { contextBridge, ipcRenderer } = require('electron');

const CLIPBOARD_CHANNEL = 'clipboard-changed';

contextBridge.exposeInMainWorld('clipbridgeDesktop', Object.freeze({
    isDesktop: true,
    onClipboardChanged(callback) {
        if (typeof callback !== 'function') {
            return () => {};
        }
        const listener = (_event, text) => {
            if (typeof text === 'string' && text.length > 0) {
                callback(text);
            }
        };
        ipcRenderer.on(CLIPBOARD_CHANNEL, listener);
        return () => {
            ipcRenderer.removeListener(CLIPBOARD_CHANNEL, listener);
        };
    }
}));

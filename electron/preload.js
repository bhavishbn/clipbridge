const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clipbridgeDesktop', {
    onCopiedFiles(callback) {
        ipcRenderer.on('clipboard-files-changed', (_event, files) => callback(files));
    },
    saveReceivedFile(file) {
        return ipcRenderer.invoke('save-received-file', file);
    }
});

const { contextBridge, ipcRenderer } = require('electron');

const CLIPBOARD_CHANNEL = 'clipboard-changed';
const DESKTOP_ACTION_CHANNEL = 'desktop-action';
const HOSTED_WEB_URL = 'https://bhavishbn.github.io/clipbridge/';
const ALLOWED_ACTIONS = new Set(['send-clipboard', 'toggle-pause', 'settings-updated']);

function normalizeClipboardPayload(payload) {
    if (typeof payload === 'string' && payload.length > 0) {
        return { type: 'text', data: payload };
    }
    if (!payload || typeof payload !== 'object') {
        return null;
    }
    if (payload.type === 'text' && typeof payload.data === 'string' && payload.data.length > 0) {
        return { type: 'text', data: payload.data };
    }
    if (
        payload.type === 'image' &&
        payload.mimeType === 'image/png' &&
        typeof payload.data === 'string' &&
        payload.data.startsWith('data:image/png;base64,')
    ) {
        return { type: 'image', mimeType: 'image/png', data: payload.data };
    }
    if (payload.type === 'image_oversized' && typeof payload.sizeBytes === 'number') {
        return {
            type: 'image_oversized',
            sizeBytes: payload.sizeBytes,
            encodedLength: Number(payload.encodedLength) || 0
        };
    }
    return null;
}

contextBridge.exposeInMainWorld(
    'clipbridgeDesktop',
    Object.freeze({
        isDesktop: true,
        hostedWebUrl: HOSTED_WEB_URL,
        onClipboardChanged(callback) {
            if (typeof callback !== 'function') {
                return () => {};
            }
            const listener = (_event, payload) => {
                const normalized = normalizeClipboardPayload(payload);
                if (normalized) {
                    callback(normalized);
                }
            };
            ipcRenderer.on(CLIPBOARD_CHANNEL, listener);
            return () => {
                ipcRenderer.removeListener(CLIPBOARD_CHANNEL, listener);
            };
        },
        onDesktopAction(callback) {
            if (typeof callback !== 'function') {
                return () => {};
            }
            const listener = (_event, action) => {
                if (typeof action === 'string' && ALLOWED_ACTIONS.has(action)) {
                    callback(action);
                }
            };
            ipcRenderer.on(DESKTOP_ACTION_CHANNEL, listener);
            return () => {
                ipcRenderer.removeListener(DESKTOP_ACTION_CHANNEL, listener);
            };
        },
        readClipboard() {
            return ipcRenderer.invoke('clipboard:read');
        },
        writeClipboardText(text) {
            return ipcRenderer.invoke('clipboard:write-text', text);
        },
        writeClipboardImage(dataUrl) {
            return ipcRenderer.invoke('clipboard:write-image', dataUrl);
        },
        getDesktopSettings() {
            return ipcRenderer.invoke('desktop:get-settings');
        },
        setAutoLaunch(enabled) {
            return ipcRenderer.invoke('desktop:set-auto-launch', Boolean(enabled));
        },
        setPausedState(paused) {
            return ipcRenderer.invoke('desktop:set-paused', Boolean(paused));
        }
    })
);

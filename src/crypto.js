(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ClipbridgeCrypto = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const IDENTITY_DB_NAME = 'clipbridge_identity_v1';
    const TRUSTED_STORAGE_KEY = 'clipbridge_trusted_devices_v1';
    const HISTORY_STORAGE_KEY = 'clipbridge_encrypted_history_v1';

    async function loadOrCreateIdentityKeyPair(sec) {
        if (typeof indexedDB === 'undefined') {
            return sec.generateIdentityKeyPair();
        }
        try {
            const db = await new Promise((resolve, reject) => {
                const req = indexedDB.open(IDENTITY_DB_NAME, 1);
                req.onupgradeneeded = () => {
                    if (!req.result.objectStoreNames.contains('keys')) {
                        req.result.createObjectStore('keys');
                    }
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });

            const existing = await new Promise((resolve, reject) => {
                const tx = db.transaction('keys', 'readonly');
                const getReq = tx.objectStore('keys').get('deviceIdentity');
                getReq.onsuccess = () => resolve(getReq.result || null);
                getReq.onerror = () => reject(getReq.error);
            });

            if (existing && existing.privateKey && existing.publicSpki && existing.fingerprint) {
                db.close();
                return existing;
            }

            const fresh = await sec.generateIdentityKeyPair();
            await new Promise((resolve, reject) => {
                const tx = db.transaction('keys', 'readwrite');
                tx.objectStore('keys').put(fresh, 'deviceIdentity');
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            db.close();
            return fresh;
        } catch (_err) {
            return sec.generateIdentityKeyPair();
        }
    }

    async function computeImageVisualKey(dataUrl) {
        try {
            const img = new Image();
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = reject;
                img.src = dataUrl;
            });
            const canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 64;
            const ctx = canvas.getContext('2d');
            if (!ctx) return dataUrl;
            ctx.drawImage(img, 0, 0, 64, 64);
            const pixels = ctx.getImageData(0, 0, 64, 64).data;
            const digest = await window.crypto.subtle.digest('SHA-256', pixels);
            const hex = Array.from(new Uint8Array(digest))
                .map((b) => b.toString(16).padStart(2, '0'))
                .join('');
            return `${img.naturalWidth}x${img.naturalHeight}:${hex}`;
        } catch (_err) {
            return dataUrl;
        }
    }

    function loadTrustedDevices() {
        try {
            const raw = localStorage.getItem(TRUSTED_STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.filter(
                (d) =>
                    d &&
                    typeof d === 'object' &&
                    typeof d.fingerprint === 'string' &&
                    typeof d.publicSpki === 'string' &&
                    typeof d.label === 'string'
            );
        } catch (_err) {
            return [];
        }
    }

    function saveTrustedDevices(list) {
        try {
            localStorage.setItem(TRUSTED_STORAGE_KEY, JSON.stringify(list));
        } catch (_err) {
            // Storage unavailable
        }
    }

    function findTrustedDevice(fingerprint) {
        if (!fingerprint) return null;
        return loadTrustedDevices().find((d) => d.fingerprint === fingerprint) || null;
    }

    function upsertTrustedDevice(device) {
        const list = loadTrustedDevices().filter((d) => d.fingerprint !== device.fingerprint);
        list.push(device);
        saveTrustedDevices(list);
        return list;
    }

    function removeTrustedDevice(fingerprint) {
        const filtered = loadTrustedDevices().filter((d) => d.fingerprint !== fingerprint);
        saveTrustedDevices(filtered);
        return filtered;
    }

    function hasEncryptedHistory() {
        try {
            return Boolean(localStorage.getItem(HISTORY_STORAGE_KEY));
        } catch (_err) {
            return false;
        }
    }

    async function saveEncryptedHistory(sec, items, passphrase) {
        const encrypted = await sec.encryptHistoryWithPassphrase(items, passphrase);
        localStorage.setItem(HISTORY_STORAGE_KEY, encrypted);
    }

    async function unlockEncryptedHistory(sec, passphrase) {
        const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
        if (!raw) return null;
        return sec.decryptHistoryWithPassphrase(raw, passphrase);
    }

    function clearEncryptedHistoryStorage() {
        try {
            localStorage.removeItem(HISTORY_STORAGE_KEY);
        } catch (_err) {}
    }

    return {
        TRUSTED_STORAGE_KEY,
        HISTORY_STORAGE_KEY,
        loadOrCreateIdentityKeyPair,
        computeImageVisualKey,
        loadTrustedDevices,
        saveTrustedDevices,
        findTrustedDevice,
        upsertTrustedDevice,
        removeTrustedDevice,
        hasEncryptedHistory,
        saveEncryptedHistory,
        unlockEncryptedHistory,
        clearEncryptedHistoryStorage
    };
});

(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.ClipbridgePairing = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    const TOKEN_LIFETIME_MS = 10 * 60 * 1000;

    function toBase64Url(bytes) {
        let binary = '';
        bytes.forEach(byte => { binary += String.fromCharCode(byte); });
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }

    function fromBase64Url(value) {
        const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
        const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
        return Uint8Array.from(binary, character => character.charCodeAt(0));
    }

    function createOffer() {
        const cryptoApi = globalThis.crypto;
        if (!cryptoApi || !cryptoApi.subtle) throw new Error('Secure pairing requires a secure browser context.');
        const roomBytes = cryptoApi.getRandomValues(new Uint8Array(16));
        const secretBytes = cryptoApi.getRandomValues(new Uint8Array(32));
        return {
            roomId: Array.from(roomBytes, byte => byte.toString(16).padStart(2, '0')).join(''),
            displayCode: createDisplayCode(cryptoApi),
            secret: toBase64Url(secretBytes),
            expiresAt: Date.now() + TOKEN_LIFETIME_MS
        };
    }

    function createDisplayCode(cryptoApi) {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = cryptoApi.getRandomValues(new Uint8Array(6));
        return Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('');
    }

    function offerUrl(baseUrl, offer) {
        const url = new URL(baseUrl);
        url.searchParams.set('connect', offer.roomId);
        url.searchParams.set('expires', String(offer.expiresAt));
        url.searchParams.set('code', offer.displayCode);
        url.hash = `secret=${offer.secret}`;
        return url.toString();
    }

    function readOffer(urlValue, displayCode) {
        const url = new URL(urlValue);
        const roomId = url.searchParams.get('connect');
        const expiresAt = Number(url.searchParams.get('expires'));
        const fragment = new URLSearchParams(url.hash.slice(1));
        const secret = fragment.get('secret');
        const code = (displayCode || url.searchParams.get('code') || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
        if (!roomId || !secret || !Number.isFinite(expiresAt) || !/^[A-Z0-9]{6}$/.test(code)) return null;
        return { roomId, secret, expiresAt, displayCode: code };
    }

    async function importKey(secret) {
        const rawKey = fromBase64Url(secret);
        if (rawKey.byteLength !== 32) throw new Error('Invalid pairing secret.');
        return crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    }

    async function encrypt(secret, value) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const key = await importKey(secret);
        const plaintext = new TextEncoder().encode(JSON.stringify(value));
        const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
        return { secure: true, iv: toBase64Url(iv), ciphertext: toBase64Url(new Uint8Array(ciphertext)) };
    }

    async function decrypt(secret, envelope) {
        if (!envelope || envelope.secure !== true) throw new Error('Unencrypted packet rejected.');
        const key = await importKey(secret);
        const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(envelope.iv) }, key, fromBase64Url(envelope.ciphertext));
        return JSON.parse(new TextDecoder().decode(plaintext));
    }

    return { createOffer, offerUrl, readOffer, encrypt, decrypt, createDisplayCode };
});

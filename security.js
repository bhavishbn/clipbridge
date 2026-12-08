(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ClipbridgeSecurity = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const PROTOCOL_VERSION = 1;
    const PAIRING_TTL_MS = 5 * 60 * 1000;
    const REPLAY_WINDOW_SIZE = 64;
    const MAX_TEXT_LENGTH = 256 * 1024;
    const MAX_FILE_LABEL_LENGTH = 512;
    // Measured against broker.emqx.io (CONNACK maximumPacketSize = 1,048,576 bytes,
    // occasional >546 KB timeouts observed): cap encoded image data URLs at 360 KiB
    // (~270 KB raw) so JSON + AES-256-GCM + base64url envelopes stay strictly under 500 KB.
    const MAX_IMAGE_DATA_URL_LENGTH = 360 * 1024;
    const MAX_ENVELOPE_BYTES = 500 * 1000;
    const MAX_DEVICE_LABEL_LENGTH = 64;
    const FILE_CHUNK_RAW_BYTES = 192 * 1024;
    const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
    const MAX_FILE_CHUNKS = Math.ceil(MAX_FILE_SIZE_BYTES / FILE_CHUNK_RAW_BYTES);
    const MAX_CHUNK_B64_LENGTH = Math.ceil(FILE_CHUNK_RAW_BYTES / 3) * 4 + 4;
    const HISTORY_PBKDF2_ITERATIONS = 310000;

    const ALLOWED_IMAGE_MIMES = Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

    const ALLOWED_REJECT_REASONS = Object.freeze(['rejected', 'busy', 'expired', 'invalid', 'mismatch']);

    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8', { fatal: true });

    function getCrypto() {
        const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
        if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
            throw new Error('Web Crypto API is unavailable in this environment');
        }
        return c;
    }

    function getRandomBytes(length) {
        const out = new Uint8Array(length);
        getCrypto().getRandomValues(out);
        return out;
    }

    function generateRandomId(byteLength = 16) {
        return bytesToHex(getRandomBytes(byteLength));
    }

    function bytesToHex(bytes) {
        let hex = '';
        for (let i = 0; i < bytes.length; i++) {
            hex += bytes[i].toString(16).padStart(2, '0');
        }
        return hex;
    }

    function base64UrlEncode(bytes) {
        const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < arr.length; i += chunk) {
            binary += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
        }
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function base64UrlDecode(str) {
        if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
            throw new Error('Invalid base64url string');
        }
        const mod = str.length % 4;
        if (mod === 1) {
            throw new Error('Invalid base64url length');
        }
        const padded = str.replace(/-/g, '+').replace(/_/g, '/') + (mod ? '='.repeat(4 - mod) : '');
        const binary = atob(padded);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    function timingSafeEqualBytes(a, b) {
        if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) {
            return false;
        }
        let diff = 0;
        for (let i = 0; i < a.length; i++) {
            diff |= a[i] ^ b[i];
        }
        return diff === 0;
    }

    function timingSafeEqualStrings(a, b) {
        if (typeof a !== 'string' || typeof b !== 'string') {
            return false;
        }
        return timingSafeEqualBytes(encoder.encode(a), encoder.encode(b));
    }

    function concatBytes(a, b) {
        const out = new Uint8Array(a.length + b.length);
        out.set(a, 0);
        out.set(b, a.length);
        return out;
    }

    function isPlainObject(value) {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
            return false;
        }
        const proto = Object.getPrototypeOf(value);
        return proto === Object.prototype || proto === null;
    }

    function assertSafeObjectKeys(obj) {
        const keys = Object.keys(obj);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
                throw new Error('Forbidden object key');
            }
        }
    }

    function sanitizeFileName(rawName) {
        if (typeof rawName !== 'string') return 'file.bin';
        const normalized = rawName.replace(/\\/g, '/').split('/').pop() || '';
        let cleaned = '';
        for (let i = 0; i < normalized.length && cleaned.length < 180; i++) {
            const code = normalized.charCodeAt(i);
            if (code >= 0x20 && code !== 0x7f) {
                cleaned += normalized[i];
            }
        }
        cleaned = cleaned.replace(/^\.+/, '').trim();
        return cleaned || 'file.bin';
    }

    function sanitizeMimeType(rawMime) {
        if (typeof rawMime !== 'string') return 'application/octet-stream';
        const cleaned = rawMime.trim().toLowerCase().slice(0, 128);
        return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(cleaned) ? cleaned : 'application/octet-stream';
    }

    function validateBrokerUrl(rawUrl) {
        if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
            throw new Error('Enter a broker WebSocket URL');
        }
        let parsed;
        try {
            parsed = new URL(rawUrl.trim());
        } catch (_err) {
            throw new Error('Invalid broker URL');
        }
        if (parsed.protocol === 'wss:') {
            if (!parsed.hostname) {
                throw new Error('Broker URL missing hostname');
            }
            return parsed.href;
        }
        if (parsed.protocol === 'ws:') {
            const host = parsed.hostname.toLowerCase();
            if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') {
                return parsed.href;
            }
            throw new Error('Insecure ws:// is only allowed for localhost; use wss:// for remote brokers');
        }
        throw new Error('Broker URL must use wss:// (or ws://localhost for local testing)');
    }

    async function sha256Hex(bytes) {
        const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        return bytesToHex(await sha256(arr));
    }

    function bytesToBase64(bytes) {
        const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < arr.length; i += chunk) {
            binary += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
        }
        return btoa(binary);
    }

    function base64ToBytes(b64) {
        if (
            typeof b64 !== 'string' ||
            b64.length === 0 ||
            b64.length % 4 !== 0 ||
            !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)
        ) {
            throw new Error('Invalid base64 payload');
        }
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    async function assembleAndVerifyFile({ expectedBytes, expectedSha256Hex, chunks }) {
        if (!Array.isArray(chunks) || chunks.length === 0) {
            throw new Error('Missing file chunks');
        }
        const combined = new Uint8Array(expectedBytes);
        let offset = 0;
        for (let i = 0; i < chunks.length; i++) {
            const part = chunks[i];
            if (!(part instanceof Uint8Array) || offset + part.length > expectedBytes) {
                throw new Error('File chunk size mismatch');
            }
            combined.set(part, offset);
            offset += part.length;
        }
        if (offset !== expectedBytes) {
            throw new Error('Incomplete file transfer');
        }
        const actualHash = await sha256Hex(combined);
        if (!timingSafeEqualStrings(actualHash, expectedSha256Hex)) {
            throw new Error('File integrity check (SHA-256) failed');
        }
        return combined;
    }

    async function generateIdentityKeyPair() {
        const subtle = getCrypto().subtle;
        const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
        const spkiBytes = new Uint8Array(await subtle.exportKey('spki', kp.publicKey));
        const fpHex = (await sha256Hex(spkiBytes)).slice(0, 16).toUpperCase();
        const fingerprint = `${fpHex.slice(0, 4)}-${fpHex.slice(4, 8)}-${fpHex.slice(8, 12)}-${fpHex.slice(12, 16)}`;
        return {
            privateKey: kp.privateKey,
            publicKey: kp.publicKey,
            publicSpki: base64UrlEncode(spkiBytes),
            fingerprint
        };
    }

    async function computeIdentityFingerprint(publicSpki) {
        const bytes = base64UrlDecode(publicSpki);
        const fpHex = (await sha256Hex(bytes)).slice(0, 16).toUpperCase();
        return `${fpHex.slice(0, 4)}-${fpHex.slice(4, 8)}-${fpHex.slice(8, 12)}-${fpHex.slice(12, 16)}`;
    }

    async function signIdentityProof(privateKey, transcriptHash) {
        const sig = await getCrypto().subtle.sign(
            { name: 'ECDSA', hash: 'SHA-256' },
            privateKey,
            encoder.encode(`clipbridge:id:v1|${transcriptHash}`)
        );
        return base64UrlEncode(new Uint8Array(sig));
    }

    async function verifyIdentityProof(publicSpki, transcriptHash, sigB64u) {
        const spkiBytes = base64UrlDecode(publicSpki);
        if (spkiBytes.length < 65 || spkiBytes.length > 256) {
            return false;
        }
        const sigBytes = base64UrlDecode(sigB64u);
        const pubKey = await getCrypto().subtle.importKey(
            'spki',
            spkiBytes,
            { name: 'ECDSA', namedCurve: 'P-256' },
            false,
            ['verify']
        );
        return getCrypto().subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' },
            pubKey,
            sigBytes,
            encoder.encode(`clipbridge:id:v1|${transcriptHash}`)
        );
    }

    async function deriveHistoryKey(passphrase, saltBytes, iterations = HISTORY_PBKDF2_ITERATIONS) {
        if (typeof passphrase !== 'string' || passphrase.length < 4) {
            throw new Error('Passphrase must be at least 4 characters');
        }
        const subtle = getCrypto().subtle;
        const baseKey = await subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
        return subtle.deriveKey(
            { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    }

    async function encryptHistoryWithPassphrase(items, passphrase) {
        if (!Array.isArray(items)) {
            throw new Error('History must be an array');
        }
        const sanitized = items.map((item) => ({
            id: typeof item.id === 'string' ? item.id.slice(0, 64) : generateRandomId(8),
            type: item.type === 'image' || item.type === 'file' ? item.type : 'text',
            data: typeof item.data === 'string' ? item.data : '',
            mimeType: item.mimeType || null,
            fileName: item.fileName ? sanitizeFileName(item.fileName) : null,
            totalBytes: Number.isSafeInteger(item.totalBytes) ? item.totalBytes : null,
            direction: item.direction === 'sent' ? 'sent' : 'received',
            timestamp: item.timestamp ? new Date(item.timestamp).toISOString() : new Date().toISOString(),
            pinned: Boolean(item.pinned)
        }));
        const salt = getRandomBytes(16);
        const iv = getRandomBytes(12);
        const key = await deriveHistoryKey(passphrase, salt, HISTORY_PBKDF2_ITERATIONS);
        const ct = await getCrypto().subtle.encrypt(
            { name: 'AES-GCM', iv, additionalData: encoder.encode('clipbridge:history:v1') },
            key,
            encoder.encode(JSON.stringify(sanitized))
        );
        return JSON.stringify({
            v: 1,
            kdf: 'PBKDF2-SHA-256',
            iter: HISTORY_PBKDF2_ITERATIONS,
            salt: base64UrlEncode(salt),
            iv: base64UrlEncode(iv),
            ct: base64UrlEncode(new Uint8Array(ct))
        });
    }

    async function decryptHistoryWithPassphrase(encryptedJson, passphrase) {
        const box = parseSafeJsonObject(encryptedJson);
        if (box.v !== 1 || box.kdf !== 'PBKDF2-SHA-256' || !Number.isSafeInteger(box.iter) || box.iter < 100000) {
            throw new Error('Invalid encrypted history envelope');
        }
        const salt = base64UrlDecode(box.salt);
        const iv = base64UrlDecode(box.iv);
        const ct = base64UrlDecode(box.ct);
        if (salt.length !== 16 || iv.length !== 12) {
            throw new Error('Corrupt encrypted history parameters');
        }
        const key = await deriveHistoryKey(passphrase, salt, box.iter);
        const plain = await getCrypto().subtle.decrypt(
            { name: 'AES-GCM', iv, additionalData: encoder.encode('clipbridge:history:v1') },
            key,
            ct
        );
        const parsed = JSON.parse(decoder.decode(new Uint8Array(plain)));
        if (!Array.isArray(parsed)) {
            throw new Error('Invalid history payload');
        }
        const out = [];
        for (const entry of parsed) {
            if (!isPlainObject(entry)) continue;
            assertSafeObjectKeys(entry);
            if (entry.type === 'image') {
                validateImageContent(entry.mimeType, entry.data);
            } else if (entry.type === 'text') {
                if (typeof entry.data !== 'string' || entry.data.length > MAX_TEXT_LENGTH) continue;
            } else if (entry.type === 'file') {
                if (typeof entry.data !== 'string' || entry.data.length > MAX_FILE_LABEL_LENGTH) continue;
            } else {
                continue;
            }
            out.push({
                id: typeof entry.id === 'string' ? entry.id.slice(0, 64) : generateRandomId(8),
                type: entry.type,
                data: entry.data,
                mimeType: entry.mimeType || null,
                fileName: entry.fileName ? sanitizeFileName(entry.fileName) : null,
                totalBytes: Number.isSafeInteger(entry.totalBytes) ? entry.totalBytes : null,
                direction: entry.direction === 'sent' ? 'sent' : 'received',
                timestamp: new Date(entry.timestamp || Date.now()),
                pinned: Boolean(entry.pinned)
            });
        }
        return out;
    }

    function parseSafeJsonObject(raw) {
        if (typeof raw !== 'string') {
            throw new Error('Expected JSON string');
        }
        const parsed = JSON.parse(raw);
        if (!isPlainObject(parsed)) {
            throw new Error('Expected JSON object');
        }
        assertSafeObjectKeys(parsed);
        return parsed;
    }

    function sanitizeDeviceLabel(raw) {
        if (typeof raw !== 'string') {
            return 'Device';
        }
        let cleaned = '';
        for (let i = 0; i < raw.length && cleaned.length < MAX_DEVICE_LABEL_LENGTH; i++) {
            const code = raw.charCodeAt(i);
            if (code >= 0x20 && code !== 0x7f) {
                cleaned += raw[i];
            }
        }
        cleaned = cleaned.trim();
        return cleaned || 'Device';
    }

    function generatePairingSecret(options = {}) {
        const nowFn = typeof options.now === 'function' ? options.now : Date.now;
        const ttlMs = Number.isFinite(options.ttlMs) && options.ttlMs > 0 ? options.ttlMs : PAIRING_TTL_MS;
        const secretBytes = getRandomBytes(32);
        const createdAt = nowFn();
        return {
            secretBytes,
            pairingCode: base64UrlEncode(secretBytes),
            createdAt,
            expiresAt: createdAt + ttlMs
        };
    }

    function parsePairingInput(raw) {
        if (typeof raw !== 'string') {
            throw new Error('Enter a pairing link or 256-bit pairing code');
        }
        const trimmed = raw.trim();
        if (!trimmed) {
            throw new Error('Enter a pairing link or 256-bit pairing code');
        }

        let code = trimmed;
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.includes('#')) {
            if (trimmed.includes('?connect=')) {
                throw new Error('Legacy ?connect= links are not supported; use a secure #k= pairing link');
            }
            const hashIndex = trimmed.indexOf('#');
            if (hashIndex === -1) {
                throw new Error('Pairing link is missing the #k= secret fragment');
            }
            const fragment = trimmed.slice(hashIndex + 1);
            const params = new URLSearchParams(fragment);
            code = (params.get('k') || '').trim();
        }

        if (!/^[A-Za-z0-9_-]{43}$/.test(code)) {
            throw new Error('Invalid pairing code format; expected a 256-bit pairing code or #k= link');
        }
        const secretBytes = base64UrlDecode(code);
        if (secretBytes.length !== 32) {
            throw new Error('Pairing secret must be 256 bits');
        }
        return {
            pairingCode: code,
            secretBytes
        };
    }

    async function sha256(bytes) {
        const buf = await getCrypto().subtle.digest('SHA-256', bytes);
        return new Uint8Array(buf);
    }

    async function importHkdfKey(ikmBytes) {
        return getCrypto().subtle.importKey('raw', ikmBytes, 'HKDF', false, ['deriveBits', 'deriveKey']);
    }

    async function hkdfBits(ikmBytes, saltBytes, infoStr, bitLength) {
        const baseKey = await importHkdfKey(ikmBytes);
        const bits = await getCrypto().subtle.deriveBits(
            { name: 'HKDF', hash: 'SHA-256', salt: saltBytes, info: encoder.encode(infoStr) },
            baseKey,
            bitLength
        );
        return new Uint8Array(bits);
    }

    async function hkdfAesKey(ikmBytes, saltBytes, infoStr) {
        const baseKey = await importHkdfKey(ikmBytes);
        return getCrypto().subtle.deriveKey(
            { name: 'HKDF', hash: 'SHA-256', salt: saltBytes, info: encoder.encode(infoStr) },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    }

    async function derivePairingMaterial(secretBytes) {
        if (!(secretBytes instanceof Uint8Array) || secretBytes.length !== 32) {
            throw new Error('Expected 32-byte pairing secret');
        }
        const salt = encoder.encode('clipbridge-v1');
        const topicBytes = await hkdfBits(secretBytes, salt, 'clipbridge:pairing-topic:v1', 256);
        const pairingTopicId = bytesToHex(topicBytes.slice(0, 16));
        const pairingTopic = `clipbridge/v1/p/${pairingTopicId}`;
        const pairingAesKey = await hkdfAesKey(secretBytes, salt, 'clipbridge:pairing-aes-gcm:v1');
        return { pairingTopicId, pairingTopic, pairingAesKey };
    }

    async function generateEphemeralKeyPair() {
        const subtle = getCrypto().subtle;
        const keyPair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
        const spki = await subtle.exportKey('spki', keyPair.publicKey);
        return {
            privateKey: keyPair.privateKey,
            publicSpki: base64UrlEncode(new Uint8Array(spki))
        };
    }

    async function importEphemeralPublicKey(publicSpki) {
        const bytes = base64UrlDecode(publicSpki);
        if (bytes.length < 65 || bytes.length > 256) {
            throw new Error('Invalid ECDH public key length');
        }
        return getCrypto().subtle.importKey('spki', bytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    }

    async function computeCommitment({ pairingTopicId, guestId, guestPubSpki, commitNonce }) {
        const preimage = `clipbridge:commit:v1|${pairingTopicId}|${guestId}|${guestPubSpki}|${commitNonce}`;
        return base64UrlEncode(await sha256(encoder.encode(preimage)));
    }

    async function verifyCommitment({ commit, pairingTopicId, guestId, guestPubSpki, commitNonce }) {
        if (typeof commit !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(commit)) {
            return false;
        }
        const expected = await computeCommitment({ pairingTopicId, guestId, guestPubSpki, commitNonce });
        return timingSafeEqualStrings(commit, expected);
    }

    function formatSasFromBytes(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const limit = 4294000000;
        for (let off = 0; off + 4 <= bytes.length; off += 4) {
            const val = view.getUint32(off, false);
            if (val < limit) {
                const digits = String(val % 1000000).padStart(6, '0');
                return `${digits.slice(0, 3)}-${digits.slice(3)}`;
            }
        }
        const fallback = (view.getUint32(0, false) % 1000000).toString().padStart(6, '0');
        return `${fallback.slice(0, 3)}-${fallback.slice(3)}`;
    }

    async function deriveSessionMaterial({
        pairingSecretBytes,
        pairingTopicId,
        hostId,
        guestId,
        sessionId,
        sessionSalt,
        commitG,
        hostPubSpki,
        guestPubSpki,
        myPrivateKey,
        peerPublicSpki
    }) {
        const peerKey = await importEphemeralPublicKey(peerPublicSpki);
        const sharedBits = new Uint8Array(
            await getCrypto().subtle.deriveBits({ name: 'ECDH', public: peerKey }, myPrivateKey, 256)
        );
        const transcriptStr = [
            'clipbridge:handshake:v1',
            pairingTopicId,
            hostId,
            guestId,
            sessionId,
            sessionSalt,
            commitG,
            hostPubSpki,
            guestPubSpki
        ].join('|');
        const transcriptHashBytes = await sha256(encoder.encode(transcriptStr));
        const transcriptHash = bytesToHex(transcriptHashBytes);
        const sasBytes = await hkdfBits(sharedBits, transcriptHashBytes, 'clipbridge:sas:v1', 256);
        const sasCode = formatSasFromBytes(sasBytes);
        const ikm = concatBytes(pairingSecretBytes, sharedBits);
        const sessionAesKey = await hkdfAesKey(ikm, transcriptHashBytes, 'clipbridge:session-aes-gcm:v1');
        sharedBits.fill(0);
        ikm.fill(0);

        return {
            sessionTopic: `clipbridge/v1/s/${sessionId}`,
            sessionAesKey,
            sasCode,
            transcriptHash
        };
    }

    function buildAad(topic, sid, sender, seq) {
        return encoder.encode(`clipbridge:v1|${topic}|${sid}|${sender}|${seq}`);
    }

    function createReplayGuard({ myId, expectedSid, expectedSender = null, windowSize = REPLAY_WINDOW_SIZE }) {
        const seenBySender = new Map();

        function getSenderWindow(sender) {
            let state = seenBySender.get(sender);
            if (!state) {
                state = { maxSeq: 0, seen: new Set() };
                seenBySender.set(sender, state);
            }
            return state;
        }

        function setExpectedSender(senderId) {
            expectedSender = senderId;
        }

        function canAcceptBeforeDecrypt(envelope) {
            if (!isPlainObject(envelope)) return false;
            if (envelope.v !== PROTOCOL_VERSION) return false;
            if (envelope.sid !== expectedSid) return false;
            if (typeof envelope.sender !== 'string' || !/^[0-9a-f]{32}$/.test(envelope.sender)) return false;
            if (envelope.sender === myId) return false;
            if (expectedSender !== null && envelope.sender !== expectedSender) return false;
            if (!Number.isSafeInteger(envelope.seq) || envelope.seq < 1) return false;
            if (typeof envelope.iv !== 'string' || typeof envelope.ct !== 'string') return false;

            const state = seenBySender.get(envelope.sender);
            if (!state) return true;
            if (envelope.seq <= state.maxSeq - windowSize) return false;
            if (state.seen.has(envelope.seq)) return false;
            return true;
        }

        function commitAfterDecrypt(sender, seq) {
            const state = getSenderWindow(sender);
            state.seen.add(seq);
            if (seq > state.maxSeq) {
                state.maxSeq = seq;
                const floor = state.maxSeq - windowSize;
                for (const s of state.seen) {
                    if (s <= floor) {
                        state.seen.delete(s);
                    }
                }
            }
        }

        return {
            setExpectedSender,
            canAcceptBeforeDecrypt,
            commitAfterDecrypt
        };
    }

    function isValidHexId(val, len = 32) {
        return typeof val === 'string' && val.length === len && /^[0-9a-f]+$/.test(val);
    }

    function validateImageContent(mimeType, payload) {
        if (!ALLOWED_IMAGE_MIMES.includes(mimeType)) {
            throw new Error('Unsupported image MIME type');
        }
        if (typeof payload !== 'string' || payload.length === 0) {
            throw new Error('Image payload missing');
        }
        if (payload.length > MAX_IMAGE_DATA_URL_LENGTH) {
            throw new Error(
                `Image is too large (${Math.ceil(payload.length / 1024)} KB encoded; max ${Math.floor(MAX_IMAGE_DATA_URL_LENGTH / 1024)} KB so encrypted payload stays under 500 KB)`
            );
        }
        const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(payload);
        if (!match || match[1] !== mimeType || match[2].length % 4 !== 0) {
            throw new Error('Image payload is not a valid base64 data URL matching its MIME type');
        }
    }

    function validateInnerMessage(msg) {
        if (!isPlainObject(msg)) {
            throw new Error('Message must be an object');
        }
        assertSafeObjectKeys(msg);
        if (msg.v !== PROTOCOL_VERSION) {
            throw new Error('Unsupported protocol version');
        }
        if (typeof msg.type !== 'string') {
            throw new Error('Missing message type');
        }

        switch (msg.type) {
            case 'pair_hello': {
                if (!isValidHexId(msg.senderId)) throw new Error('Invalid pair_hello senderId');
                if (typeof msg.commitG !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(msg.commitG)) {
                    throw new Error('Invalid commitment');
                }
                return {
                    v: PROTOCOL_VERSION,
                    type: 'pair_hello',
                    senderId: msg.senderId,
                    commitG: msg.commitG,
                    deviceLabel: sanitizeDeviceLabel(msg.deviceLabel)
                };
            }
            case 'pair_challenge': {
                if (!isValidHexId(msg.senderId)) throw new Error('Invalid pair_challenge senderId');
                if (!isValidHexId(msg.sessionId)) throw new Error('Invalid sessionId');
                if (typeof msg.sessionSalt !== 'string' || !/^[A-Za-z0-9_-]{22,64}$/.test(msg.sessionSalt)) {
                    throw new Error('Invalid sessionSalt');
                }
                if (typeof msg.hostPubSpki !== 'string' || !/^[A-Za-z0-9_-]{80,256}$/.test(msg.hostPubSpki)) {
                    throw new Error('Invalid hostPubSpki');
                }
                return {
                    v: PROTOCOL_VERSION,
                    type: 'pair_challenge',
                    senderId: msg.senderId,
                    sessionId: msg.sessionId,
                    sessionSalt: msg.sessionSalt,
                    hostPubSpki: msg.hostPubSpki,
                    deviceLabel: sanitizeDeviceLabel(msg.deviceLabel)
                };
            }
            case 'pair_reveal': {
                if (!isValidHexId(msg.senderId)) throw new Error('Invalid pair_reveal senderId');
                if (typeof msg.guestPubSpki !== 'string' || !/^[A-Za-z0-9_-]{80,256}$/.test(msg.guestPubSpki)) {
                    throw new Error('Invalid guestPubSpki');
                }
                if (typeof msg.commitNonce !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(msg.commitNonce)) {
                    throw new Error('Invalid commitNonce');
                }
                return {
                    v: PROTOCOL_VERSION,
                    type: 'pair_reveal',
                    senderId: msg.senderId,
                    guestPubSpki: msg.guestPubSpki,
                    commitNonce: msg.commitNonce
                };
            }
            case 'pair_confirm': {
                if (!isValidHexId(msg.senderId)) throw new Error('Invalid pair_confirm senderId');
                if (!isValidHexId(msg.transcriptHash, 64)) throw new Error('Invalid transcriptHash');
                const out = {
                    v: PROTOCOL_VERSION,
                    type: 'pair_confirm',
                    senderId: msg.senderId,
                    transcriptHash: msg.transcriptHash
                };
                if (msg.identityPubSpki !== undefined || msg.identitySig !== undefined) {
                    if (
                        typeof msg.identityPubSpki !== 'string' ||
                        !/^[A-Za-z0-9_-]{80,256}$/.test(msg.identityPubSpki) ||
                        typeof msg.identitySig !== 'string' ||
                        !/^[A-Za-z0-9_-]{40,256}$/.test(msg.identitySig)
                    ) {
                        throw new Error('Invalid identity signature fields');
                    }
                    out.identityPubSpki = msg.identityPubSpki;
                    out.identitySig = msg.identitySig;
                }
                return out;
            }
            case 'pair_rejected': {
                const reason = ALLOWED_REJECT_REASONS.includes(msg.reason) ? msg.reason : 'rejected';
                return {
                    v: PROTOCOL_VERSION,
                    type: 'pair_rejected',
                    reason
                };
            }
            case 'heartbeat':
            case 'pong':
            case 'disconnect':
            case 'lwt_offline': {
                return {
                    v: PROTOCOL_VERSION,
                    type: msg.type
                };
            }
            case 'lwt_register': {
                if (!isValidHexId(msg.lwtSid)) throw new Error('Invalid lwtSid');
                if (!isValidHexId(msg.lwtSenderId)) throw new Error('Invalid lwtSenderId');
                if (msg.lwtTopic !== `clipbridge/v1/w/${msg.lwtSid}`) {
                    throw new Error('Invalid lwtTopic');
                }
                if (typeof msg.lwtKeyB64 !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(msg.lwtKeyB64)) {
                    throw new Error('Invalid lwtKeyB64');
                }
                const keyBytes = base64UrlDecode(msg.lwtKeyB64);
                if (keyBytes.length !== 32) {
                    throw new Error('Invalid lwtKeyB64 length');
                }
                return {
                    v: PROTOCOL_VERSION,
                    type: 'lwt_register',
                    lwtTopic: msg.lwtTopic,
                    lwtSid: msg.lwtSid,
                    lwtSenderId: msg.lwtSenderId,
                    lwtKeyB64: msg.lwtKeyB64
                };
            }
            case 'text': {
                if (
                    typeof msg.payload !== 'string' ||
                    msg.payload.length === 0 ||
                    msg.payload.length > MAX_TEXT_LENGTH
                ) {
                    throw new Error('Invalid text payload');
                }
                return {
                    v: PROTOCOL_VERSION,
                    type: 'text',
                    payload: msg.payload,
                    mimeType: null
                };
            }
            case 'image': {
                validateImageContent(msg.mimeType, msg.payload);
                return {
                    v: PROTOCOL_VERSION,
                    type: 'image',
                    payload: msg.payload,
                    mimeType: msg.mimeType
                };
            }
            case 'file': {
                if (
                    typeof msg.payload !== 'string' ||
                    msg.payload.length === 0 ||
                    msg.payload.length > MAX_FILE_LABEL_LENGTH
                ) {
                    throw new Error('Invalid file payload');
                }
                return {
                    v: PROTOCOL_VERSION,
                    type: 'file',
                    payload: msg.payload,
                    mimeType: null
                };
            }
            case 'file_start': {
                if (!isValidHexId(msg.transferId)) throw new Error('Invalid transferId');
                if (typeof msg.fileName !== 'string' || msg.fileName.length === 0) throw new Error('Invalid fileName');
                if (
                    !Number.isSafeInteger(msg.totalBytes) ||
                    msg.totalBytes < 1 ||
                    msg.totalBytes > MAX_FILE_SIZE_BYTES
                ) {
                    throw new Error(
                        `File exceeds maximum size (${Math.floor(MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB limit)`
                    );
                }
                const expectedChunks = Math.ceil(msg.totalBytes / FILE_CHUNK_RAW_BYTES);
                if (
                    !Number.isSafeInteger(msg.totalChunks) ||
                    msg.totalChunks !== expectedChunks ||
                    msg.totalChunks > MAX_FILE_CHUNKS
                ) {
                    throw new Error('Invalid totalChunks');
                }
                if (!isValidHexId(msg.sha256Hex, 64)) throw new Error('Invalid sha256Hex');
                return {
                    v: PROTOCOL_VERSION,
                    type: 'file_start',
                    transferId: msg.transferId,
                    fileName: sanitizeFileName(msg.fileName),
                    mimeType: sanitizeMimeType(msg.mimeType),
                    totalBytes: msg.totalBytes,
                    totalChunks: msg.totalChunks,
                    sha256Hex: msg.sha256Hex
                };
            }
            case 'file_chunk': {
                if (!isValidHexId(msg.transferId)) throw new Error('Invalid transferId');
                if (!Number.isSafeInteger(msg.chunkIndex) || msg.chunkIndex < 0 || msg.chunkIndex >= MAX_FILE_CHUNKS) {
                    throw new Error('Invalid chunkIndex');
                }
                if (
                    typeof msg.dataB64 !== 'string' ||
                    msg.dataB64.length === 0 ||
                    msg.dataB64.length > MAX_CHUNK_B64_LENGTH ||
                    msg.dataB64.length % 4 !== 0 ||
                    !/^[A-Za-z0-9+/]+={0,2}$/.test(msg.dataB64)
                ) {
                    throw new Error('Invalid file chunk payload');
                }
                return {
                    v: PROTOCOL_VERSION,
                    type: 'file_chunk',
                    transferId: msg.transferId,
                    chunkIndex: msg.chunkIndex,
                    dataB64: msg.dataB64
                };
            }
            case 'file_cancel': {
                if (!isValidHexId(msg.transferId)) throw new Error('Invalid transferId');
                return {
                    v: PROTOCOL_VERSION,
                    type: 'file_cancel',
                    transferId: msg.transferId,
                    reason: typeof msg.reason === 'string' ? msg.reason.slice(0, 64) : 'cancelled'
                };
            }
            default:
                throw new Error('Disallowed message type');
        }
    }

    async function encryptEnvelope({ key, topic, sid, sender, seq, innerPayload }) {
        const validated = validateInnerMessage(innerPayload);
        const iv = getRandomBytes(12);
        const plaintext = encoder.encode(JSON.stringify(validated));
        const aad = buildAad(topic, sid, sender, seq);
        const ctBuf = await getCrypto().subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plaintext);
        const envelopeJson = JSON.stringify({
            v: PROTOCOL_VERSION,
            sid,
            sender,
            seq,
            iv: base64UrlEncode(iv),
            ct: base64UrlEncode(new Uint8Array(ctBuf))
        });
        const envelopeBytes = encoder.encode(envelopeJson).length;
        if (envelopeBytes > MAX_ENVELOPE_BYTES) {
            throw new Error(`Encrypted payload (${Math.ceil(envelopeBytes / 1024)} KB) exceeds 500 KB limit`);
        }
        return { envelopeJson, envelopeBytes };
    }

    async function decryptEnvelope({ key, topic, envelopeRaw, replayGuard }) {
        const envelopeStr =
            typeof envelopeRaw === 'string'
                ? envelopeRaw
                : decoder.decode(envelopeRaw instanceof Uint8Array ? envelopeRaw : new Uint8Array(envelopeRaw));

        if (encoder.encode(envelopeStr).length > MAX_ENVELOPE_BYTES) {
            throw new Error('Envelope exceeds maximum size');
        }

        const env = parseSafeJsonObject(envelopeStr);
        if (!replayGuard.canAcceptBeforeDecrypt(env)) {
            throw new Error('Envelope rejected by replay or sender guard');
        }

        const iv = base64UrlDecode(env.iv);
        if (iv.length !== 12) {
            throw new Error('Invalid IV length');
        }
        const ct = base64UrlDecode(env.ct);
        const aad = buildAad(topic, env.sid, env.sender, env.seq);

        const plainBuf = await getCrypto().subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, ct);

        const innerObj = parseSafeJsonObject(decoder.decode(new Uint8Array(plainBuf)));
        const validated = validateInnerMessage(innerObj);
        if (typeof validated.senderId === 'string' && validated.senderId !== env.sender) {
            throw new Error('Inner senderId does not match authenticated envelope sender');
        }

        replayGuard.commitAfterDecrypt(env.sender, env.seq);
        return {
            sender: env.sender,
            seq: env.seq,
            message: validated
        };
    }

    function createHostController(options = {}) {
        const nowFn = typeof options.now === 'function' ? options.now : Date.now;
        const ttlMs = Number.isFinite(options.ttlMs) && options.ttlMs > 0 ? options.ttlMs : PAIRING_TTL_MS;
        const deviceLabel = sanitizeDeviceLabel(options.deviceLabel || 'Desktop');
        const identityKeyPair = options.identityKeyPair || null;
        const hostId = generateRandomId(16);

        let phase = 'idle';
        let pairing = null;
        let pairingMaterial = null;
        let pairingReplayGuard = null;
        let outboundPairingSeq = 0;

        let pending = null;
        let session = null;
        let sessionReplayGuard = null;
        let outboundSessionSeq = 0;
        const rejectedGuestIds = new Set();

        function wipePairing() {
            if (pairing && pairing.secretBytes) {
                pairing.secretBytes.fill(0);
            }
            pairing = null;
            pairingMaterial = null;
            pairingReplayGuard = null;
            outboundPairingSeq = 0;
        }

        function wipePendingAndSession() {
            pending = null;
            session = null;
            sessionReplayGuard = null;
            outboundSessionSeq = 0;
        }

        async function rotatePairing(reason = 'rotated') {
            const oldPairingTopic = pairingMaterial ? pairingMaterial.pairingTopic : null;
            const oldSessionTopic = session ? session.sessionTopic : pending ? pending.sessionTopic : null;
            wipePendingAndSession();
            wipePairing();
            rejectedGuestIds.clear();

            pairing = generatePairingSecret({ now: nowFn, ttlMs });
            pairingMaterial = await derivePairingMaterial(pairing.secretBytes);
            pairingReplayGuard = createReplayGuard({
                myId: hostId,
                expectedSid: pairingMaterial.pairingTopicId
            });
            phase = 'waiting';

            return {
                reason,
                oldPairingTopic,
                oldSessionTopic,
                pairingTopic: pairingMaterial.pairingTopic,
                pairingCode: pairing.pairingCode,
                expiresAt: pairing.expiresAt
            };
        }

        function isPairingExpired() {
            return !pairing || nowFn() >= pairing.expiresAt;
        }

        async function encryptPairing(innerPayload) {
            if (!pairingMaterial) {
                throw new Error('No active pairing secret');
            }
            outboundPairingSeq += 1;
            const { envelopeJson } = await encryptEnvelope({
                key: pairingMaterial.pairingAesKey,
                topic: pairingMaterial.pairingTopic,
                sid: pairingMaterial.pairingTopicId,
                sender: hostId,
                seq: outboundPairingSeq,
                innerPayload
            });
            return { topic: pairingMaterial.pairingTopic, envelopeJson };
        }

        async function encryptSession(innerPayload) {
            const target = session || pending;
            if (!target || !target.sessionAesKey) {
                throw new Error('No active session key');
            }
            outboundSessionSeq += 1;
            const { envelopeJson, envelopeBytes } = await encryptEnvelope({
                key: target.sessionAesKey,
                topic: target.sessionTopic,
                sid: target.sessionId,
                sender: hostId,
                seq: outboundSessionSeq,
                innerPayload
            });
            return { topic: target.sessionTopic, envelopeJson, envelopeBytes };
        }

        async function handleMessage(topic, rawPayload) {
            if (pairingMaterial && topic === pairingMaterial.pairingTopic) {
                const decrypted = await decryptEnvelope({
                    key: pairingMaterial.pairingAesKey,
                    topic,
                    envelopeRaw: rawPayload,
                    replayGuard: pairingReplayGuard
                });
                const msg = decrypted.message;

                if (isPairingExpired()) {
                    let rejectPacket = null;
                    if (msg.type === 'pair_hello') {
                        rejectPacket = await encryptPairing({
                            v: PROTOCOL_VERSION,
                            type: 'pair_rejected',
                            reason: 'expired'
                        });
                    }
                    const rotated = await rotatePairing('expired');
                    return { event: 'pairing_expired', rejectPacket, rotated };
                }

                if (msg.type === 'pair_hello') {
                    if (phase !== 'waiting' || rejectedGuestIds.has(msg.senderId)) {
                        const rejectPacket = await encryptPairing({
                            v: PROTOCOL_VERSION,
                            type: 'pair_rejected',
                            reason: phase === 'waiting' ? 'rejected' : 'busy'
                        });
                        return { event: 'third_device_rejected', senderId: msg.senderId, rejectPacket };
                    }

                    const hostKeyPair = await generateEphemeralKeyPair();
                    const sessionId = generateRandomId(16);
                    const sessionSalt = base64UrlEncode(getRandomBytes(16));
                    const sessionTopic = `clipbridge/v1/s/${sessionId}`;

                    pending = {
                        guestId: msg.senderId,
                        guestLabel: msg.deviceLabel,
                        commitG: msg.commitG,
                        hostKeyPair,
                        sessionId,
                        sessionSalt,
                        sessionTopic,
                        localConfirmed: false,
                        remoteConfirmed: false
                    };
                    phase = 'awaiting_reveal';

                    const challengePacket = await encryptPairing({
                        v: PROTOCOL_VERSION,
                        type: 'pair_challenge',
                        senderId: hostId,
                        sessionId,
                        sessionSalt,
                        hostPubSpki: hostKeyPair.publicSpki,
                        deviceLabel
                    });
                    return {
                        event: 'challenge_sent',
                        sessionTopic,
                        challengePacket
                    };
                }

                if (msg.type === 'pair_reveal') {
                    if (phase !== 'awaiting_reveal' || !pending || msg.senderId !== pending.guestId) {
                        const rejectPacket = await encryptPairing({
                            v: PROTOCOL_VERSION,
                            type: 'pair_rejected',
                            reason: 'busy'
                        });
                        return { event: 'third_device_rejected', senderId: msg.senderId, rejectPacket };
                    }

                    const validCommit = await verifyCommitment({
                        commit: pending.commitG,
                        pairingTopicId: pairingMaterial.pairingTopicId,
                        guestId: pending.guestId,
                        guestPubSpki: msg.guestPubSpki,
                        commitNonce: msg.commitNonce
                    });

                    if (!validCommit) {
                        const rejectPacket = await encryptPairing({
                            v: PROTOCOL_VERSION,
                            type: 'pair_rejected',
                            reason: 'invalid'
                        });
                        const rotated = await rotatePairing('commit_mismatch');
                        return { event: 'commit_mismatch', rejectPacket, rotated };
                    }

                    const derived = await deriveSessionMaterial({
                        pairingSecretBytes: pairing.secretBytes,
                        pairingTopicId: pairingMaterial.pairingTopicId,
                        hostId,
                        guestId: pending.guestId,
                        sessionId: pending.sessionId,
                        sessionSalt: pending.sessionSalt,
                        commitG: pending.commitG,
                        hostPubSpki: pending.hostKeyPair.publicSpki,
                        guestPubSpki: msg.guestPubSpki,
                        myPrivateKey: pending.hostKeyPair.privateKey,
                        peerPublicSpki: msg.guestPubSpki
                    });

                    pending.sessionAesKey = derived.sessionAesKey;
                    pending.sasCode = derived.sasCode;
                    pending.transcriptHash = derived.transcriptHash;
                    sessionReplayGuard = createReplayGuard({
                        myId: hostId,
                        expectedSid: pending.sessionId,
                        expectedSender: pending.guestId
                    });
                    phase = 'awaiting_confirm';

                    return {
                        event: 'awaiting_confirm',
                        sasCode: derived.sasCode,
                        peerLabel: pending.guestLabel,
                        sessionTopic: pending.sessionTopic
                    };
                }

                return { event: 'ignored' };
            }

            const active = session || pending;
            if (active && active.sessionAesKey && topic === active.sessionTopic) {
                const decrypted = await decryptEnvelope({
                    key: active.sessionAesKey,
                    topic,
                    envelopeRaw: rawPayload,
                    replayGuard: sessionReplayGuard
                });
                const msg = decrypted.message;

                if (msg.type === 'pair_rejected') {
                    const rotated = await rotatePairing('peer_rejected');
                    return { event: 'rejected', reason: msg.reason, rotated };
                }

                if (msg.type === 'pair_confirm') {
                    if (phase !== 'awaiting_confirm' || !pending) {
                        throw new Error('Unexpected pair_confirm');
                    }
                    if (!timingSafeEqualStrings(msg.transcriptHash, pending.transcriptHash)) {
                        const rejectPacket = await encryptSession({
                            v: PROTOCOL_VERSION,
                            type: 'pair_rejected',
                            reason: 'mismatch'
                        });
                        const rotated = await rotatePairing('transcript_mismatch');
                        return { event: 'mismatch', rejectPacket, rotated };
                    }
                    if (msg.identityPubSpki) {
                        const validSig = await verifyIdentityProof(
                            msg.identityPubSpki,
                            pending.transcriptHash,
                            msg.identitySig
                        );
                        if (!validSig) {
                            const rejectPacket = await encryptSession({
                                v: PROTOCOL_VERSION,
                                type: 'pair_rejected',
                                reason: 'invalid'
                            });
                            const rotated = await rotatePairing('identity_invalid');
                            return { event: 'mismatch', rejectPacket, rotated };
                        }
                        pending.peerIdentity = {
                            publicSpki: msg.identityPubSpki,
                            fingerprint: await computeIdentityFingerprint(msg.identityPubSpki)
                        };
                    }
                    pending.remoteConfirmed = true;
                    if (pending.localConfirmed) {
                        return finalizePairedSession();
                    }
                    return { event: 'remote_confirmed', peerIdentity: pending.peerIdentity || null };
                }

                if (phase !== 'paired') {
                    throw new Error('Session is not activated until mutual confirmation completes');
                }

                if (msg.type === 'disconnect') {
                    const rotated = await rotatePairing('partner_disconnected');
                    return { event: 'partner_disconnected', rotated };
                }

                return { event: 'session_message', message: msg };
            }

            return { event: 'unknown_topic' };
        }

        function finalizePairedSession() {
            const oldPairingTopic = pairingMaterial ? pairingMaterial.pairingTopic : null;
            session = {
                sessionId: pending.sessionId,
                sessionTopic: pending.sessionTopic,
                sessionAesKey: pending.sessionAesKey,
                partnerId: pending.guestId,
                peerLabel: pending.guestLabel,
                sasCode: pending.sasCode,
                peerIdentity: pending.peerIdentity || null
            };
            pending = null;
            phase = 'paired';
            // Rotate/retire pairing secret immediately on successful pairing
            wipePairing();
            return {
                event: 'paired',
                oldPairingTopic,
                sessionTopic: session.sessionTopic,
                peerLabel: session.peerLabel,
                sasCode: session.sasCode,
                peerIdentity: session.peerIdentity
            };
        }

        async function confirmSasMatch() {
            if (phase !== 'awaiting_confirm' || !pending) {
                throw new Error('No pending handshake to confirm');
            }
            pending.localConfirmed = true;
            const confirmMsg = {
                v: PROTOCOL_VERSION,
                type: 'pair_confirm',
                senderId: hostId,
                transcriptHash: pending.transcriptHash
            };
            if (identityKeyPair && identityKeyPair.privateKey && identityKeyPair.publicSpki) {
                confirmMsg.identityPubSpki = identityKeyPair.publicSpki;
                confirmMsg.identitySig = await signIdentityProof(identityKeyPair.privateKey, pending.transcriptHash);
            }
            const confirmPacket = await encryptSession(confirmMsg);
            if (pending.remoteConfirmed) {
                const finalized = finalizePairedSession();
                return { ...finalized, confirmPacket };
            }
            return { event: 'local_confirmed', confirmPacket };
        }

        async function rejectPairing(reason = 'rejected') {
            let rejectPacket = null;
            if (phase === 'awaiting_confirm' && pending && pending.sessionAesKey) {
                rejectPacket = await encryptSession({
                    v: PROTOCOL_VERSION,
                    type: 'pair_rejected',
                    reason
                });
            } else if (pairingMaterial) {
                rejectPacket = await encryptPairing({
                    v: PROTOCOL_VERSION,
                    type: 'pair_rejected',
                    reason
                });
            }
            if (pending && pending.guestId) {
                rejectedGuestIds.add(pending.guestId);
            }
            const rotated = await rotatePairing(reason);
            return { event: 'rejected', rejectPacket, rotated };
        }

        async function sendSessionMessage(innerPayload) {
            if (phase !== 'paired' || !session) {
                throw new Error('Session is not paired');
            }
            return encryptSession(innerPayload);
        }

        async function disconnect() {
            let disconnectPacket = null;
            if (phase === 'paired' && session) {
                disconnectPacket = await encryptSession({
                    v: PROTOCOL_VERSION,
                    type: 'disconnect'
                });
            }
            const rotated = await rotatePairing('disconnect');
            return { disconnectPacket, rotated };
        }

        return {
            getHostId: () => hostId,
            getPhase: () => phase,
            getPairingInfo: () =>
                pairingMaterial && pairing
                    ? {
                          pairingTopic: pairingMaterial.pairingTopic,
                          pairingCode: pairing.pairingCode,
                          expiresAt: pairing.expiresAt
                      }
                    : null,
            getSessionTopic: () => (session ? session.sessionTopic : pending ? pending.sessionTopic : null),
            isPairingExpired,
            rotatePairing,
            handleMessage,
            confirmSasMatch,
            rejectPairing,
            sendSessionMessage,
            disconnect
        };
    }

    async function createGuestController(options = {}) {
        const deviceLabel = sanitizeDeviceLabel(options.deviceLabel || 'Guest');
        const identityKeyPair = options.identityKeyPair || null;
        const parsed = parsePairingInput(options.pairingInput);
        const guestId = generateRandomId(16);
        const pairingMaterial = await derivePairingMaterial(parsed.secretBytes);
        const pairingReplayGuard = createReplayGuard({
            myId: guestId,
            expectedSid: pairingMaterial.pairingTopicId
        });
        const guestKeyPair = await generateEphemeralKeyPair();
        const commitNonce = base64UrlEncode(getRandomBytes(32));
        const commitG = await computeCommitment({
            pairingTopicId: pairingMaterial.pairingTopicId,
            guestId,
            guestPubSpki: guestKeyPair.publicSpki,
            commitNonce
        });

        let phase = 'init';
        let outboundPairingSeq = 0;
        let outboundSessionSeq = 0;
        let session = null;
        let sessionReplayGuard = null;

        function wipePairingMaterial() {
            parsed.secretBytes.fill(0);
        }

        async function encryptPairing(innerPayload) {
            outboundPairingSeq += 1;
            const { envelopeJson } = await encryptEnvelope({
                key: pairingMaterial.pairingAesKey,
                topic: pairingMaterial.pairingTopic,
                sid: pairingMaterial.pairingTopicId,
                sender: guestId,
                seq: outboundPairingSeq,
                innerPayload
            });
            return { topic: pairingMaterial.pairingTopic, envelopeJson };
        }

        async function encryptSession(innerPayload) {
            if (!session || !session.sessionAesKey) {
                throw new Error('No active guest session');
            }
            outboundSessionSeq += 1;
            const { envelopeJson, envelopeBytes } = await encryptEnvelope({
                key: session.sessionAesKey,
                topic: session.sessionTopic,
                sid: session.sessionId,
                sender: guestId,
                seq: outboundSessionSeq,
                innerPayload
            });
            return { topic: session.sessionTopic, envelopeJson, envelopeBytes };
        }

        async function startHandshake() {
            if (phase !== 'init') {
                throw new Error('Handshake already started');
            }
            phase = 'hello_sent';
            return encryptPairing({
                v: PROTOCOL_VERSION,
                type: 'pair_hello',
                senderId: guestId,
                commitG,
                deviceLabel
            });
        }

        async function handleMessage(topic, rawPayload) {
            if (topic === pairingMaterial.pairingTopic) {
                const decrypted = await decryptEnvelope({
                    key: pairingMaterial.pairingAesKey,
                    topic,
                    envelopeRaw: rawPayload,
                    replayGuard: pairingReplayGuard
                });
                const msg = decrypted.message;

                if (msg.type === 'pair_rejected') {
                    phase = 'rejected';
                    wipePairingMaterial();
                    session = null;
                    return { event: 'rejected', reason: msg.reason };
                }

                if (msg.type === 'pair_challenge') {
                    if (phase !== 'hello_sent') {
                        throw new Error('Unexpected pair_challenge');
                    }
                    pairingReplayGuard.setExpectedSender(msg.senderId);
                    const derived = await deriveSessionMaterial({
                        pairingSecretBytes: parsed.secretBytes,
                        pairingTopicId: pairingMaterial.pairingTopicId,
                        hostId: msg.senderId,
                        guestId,
                        sessionId: msg.sessionId,
                        sessionSalt: msg.sessionSalt,
                        commitG,
                        hostPubSpki: msg.hostPubSpki,
                        guestPubSpki: guestKeyPair.publicSpki,
                        myPrivateKey: guestKeyPair.privateKey,
                        peerPublicSpki: msg.hostPubSpki
                    });

                    session = {
                        sessionId: msg.sessionId,
                        sessionTopic: derived.sessionTopic,
                        sessionAesKey: derived.sessionAesKey,
                        hostId: msg.senderId,
                        peerLabel: msg.deviceLabel,
                        sasCode: derived.sasCode,
                        transcriptHash: derived.transcriptHash,
                        localConfirmed: false,
                        remoteConfirmed: false
                    };
                    sessionReplayGuard = createReplayGuard({
                        myId: guestId,
                        expectedSid: msg.sessionId,
                        expectedSender: msg.senderId
                    });
                    phase = 'awaiting_confirm';

                    const revealPacket = await encryptPairing({
                        v: PROTOCOL_VERSION,
                        type: 'pair_reveal',
                        senderId: guestId,
                        guestPubSpki: guestKeyPair.publicSpki,
                        commitNonce
                    });

                    return {
                        event: 'awaiting_confirm',
                        sasCode: derived.sasCode,
                        peerLabel: msg.deviceLabel,
                        sessionTopic: derived.sessionTopic,
                        revealPacket
                    };
                }

                return { event: 'ignored' };
            }

            if (session && topic === session.sessionTopic) {
                const decrypted = await decryptEnvelope({
                    key: session.sessionAesKey,
                    topic,
                    envelopeRaw: rawPayload,
                    replayGuard: sessionReplayGuard
                });
                const msg = decrypted.message;

                if (msg.type === 'pair_rejected') {
                    phase = 'rejected';
                    wipePairingMaterial();
                    session = null;
                    return { event: 'rejected', reason: msg.reason };
                }

                if (msg.type === 'pair_confirm') {
                    if (phase !== 'awaiting_confirm') {
                        throw new Error('Unexpected pair_confirm');
                    }
                    if (!timingSafeEqualStrings(msg.transcriptHash, session.transcriptHash)) {
                        const rejectPacket = await encryptSession({
                            v: PROTOCOL_VERSION,
                            type: 'pair_rejected',
                            reason: 'mismatch'
                        });
                        phase = 'rejected';
                        wipePairingMaterial();
                        session = null;
                        return { event: 'mismatch', rejectPacket };
                    }
                    if (msg.identityPubSpki) {
                        const validSig = await verifyIdentityProof(
                            msg.identityPubSpki,
                            session.transcriptHash,
                            msg.identitySig
                        );
                        if (!validSig) {
                            const rejectPacket = await encryptSession({
                                v: PROTOCOL_VERSION,
                                type: 'pair_rejected',
                                reason: 'invalid'
                            });
                            phase = 'rejected';
                            wipePairingMaterial();
                            session = null;
                            return { event: 'mismatch', rejectPacket };
                        }
                        session.peerIdentity = {
                            publicSpki: msg.identityPubSpki,
                            fingerprint: await computeIdentityFingerprint(msg.identityPubSpki)
                        };
                    }
                    session.remoteConfirmed = true;
                    if (session.localConfirmed) {
                        phase = 'paired';
                        wipePairingMaterial();
                        return {
                            event: 'paired',
                            oldPairingTopic: pairingMaterial.pairingTopic,
                            sessionTopic: session.sessionTopic,
                            peerLabel: session.peerLabel,
                            sasCode: session.sasCode,
                            peerIdentity: session.peerIdentity || null
                        };
                    }
                    return { event: 'remote_confirmed', peerIdentity: session.peerIdentity || null };
                }

                if (phase !== 'paired') {
                    throw new Error('Session is not activated until mutual confirmation completes');
                }

                if (msg.type === 'disconnect') {
                    phase = 'disconnected';
                    session = null;
                    return { event: 'partner_disconnected' };
                }

                return { event: 'session_message', message: msg };
            }

            return { event: 'unknown_topic' };
        }

        async function confirmSasMatch() {
            if (phase !== 'awaiting_confirm' || !session) {
                throw new Error('No pending handshake to confirm');
            }
            session.localConfirmed = true;
            const confirmMsg = {
                v: PROTOCOL_VERSION,
                type: 'pair_confirm',
                senderId: guestId,
                transcriptHash: session.transcriptHash
            };
            if (identityKeyPair && identityKeyPair.privateKey && identityKeyPair.publicSpki) {
                confirmMsg.identityPubSpki = identityKeyPair.publicSpki;
                confirmMsg.identitySig = await signIdentityProof(identityKeyPair.privateKey, session.transcriptHash);
            }
            const confirmPacket = await encryptSession(confirmMsg);
            if (session.remoteConfirmed) {
                phase = 'paired';
                wipePairingMaterial();
                return {
                    event: 'paired',
                    oldPairingTopic: pairingMaterial.pairingTopic,
                    sessionTopic: session.sessionTopic,
                    peerLabel: session.peerLabel,
                    sasCode: session.sasCode,
                    peerIdentity: session.peerIdentity || null,
                    confirmPacket
                };
            }
            return { event: 'local_confirmed', confirmPacket };
        }

        async function rejectPairing(reason = 'rejected') {
            let rejectPacket = null;
            if (session && session.sessionAesKey) {
                rejectPacket = await encryptSession({
                    v: PROTOCOL_VERSION,
                    type: 'pair_rejected',
                    reason
                });
            }
            phase = 'rejected';
            wipePairingMaterial();
            session = null;
            return { event: 'rejected', rejectPacket };
        }

        async function sendSessionMessage(innerPayload) {
            if (phase !== 'paired' || !session) {
                throw new Error('Session is not paired');
            }
            return encryptSession(innerPayload);
        }

        async function disconnect() {
            let disconnectPacket = null;
            if (phase === 'paired' && session) {
                disconnectPacket = await encryptSession({
                    v: PROTOCOL_VERSION,
                    type: 'disconnect'
                });
            }
            phase = 'disconnected';
            wipePairingMaterial();
            session = null;
            return { disconnectPacket };
        }

        return {
            getGuestId: () => guestId,
            getPhase: () => phase,
            getPairingTopic: () => pairingMaterial.pairingTopic,
            getSessionTopic: () => (session ? session.sessionTopic : null),
            startHandshake,
            handleMessage,
            confirmSasMatch,
            rejectPairing,
            sendSessionMessage,
            disconnect
        };
    }

    async function createLwtRecord() {
        const lwtSid = generateRandomId(16);
        const lwtSenderId = generateRandomId(16);
        const lwtTopic = `clipbridge/v1/w/${lwtSid}`;
        const lwtKeyBytes = getRandomBytes(32);
        const lwtKeyB64 = base64UrlEncode(lwtKeyBytes);
        const lwtAesKey = await getCrypto().subtle.importKey(
            'raw',
            lwtKeyBytes,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
        const { envelopeJson } = await encryptEnvelope({
            key: lwtAesKey,
            topic: lwtTopic,
            sid: lwtSid,
            sender: lwtSenderId,
            seq: 1,
            innerPayload: {
                v: PROTOCOL_VERSION,
                type: 'lwt_offline'
            }
        });
        lwtKeyBytes.fill(0);
        return {
            lwtTopic,
            lwtSid,
            lwtSenderId,
            lwtKeyB64,
            willEnvelopeJson: envelopeJson
        };
    }

    async function createLwtVerifier(regMsg) {
        const validated = validateInnerMessage(regMsg);
        if (validated.type !== 'lwt_register') {
            throw new Error('Expected lwt_register message');
        }
        const rawKey = base64UrlDecode(validated.lwtKeyB64);
        const lwtAesKey = await getCrypto().subtle.importKey('raw', rawKey, { name: 'AES-GCM', length: 256 }, false, [
            'decrypt'
        ]);
        rawKey.fill(0);

        let guard = createReplayGuard({
            myId: '0'.repeat(32),
            expectedSid: validated.lwtSid,
            expectedSender: validated.lwtSenderId
        });

        async function verifyOfflineEnvelope(envelopeRaw) {
            const dec = await decryptEnvelope({
                key: lwtAesKey,
                topic: validated.lwtTopic,
                envelopeRaw,
                replayGuard: guard
            });
            if (dec.message.type !== 'lwt_offline') {
                throw new Error('Unexpected LWT message type');
            }
            return true;
        }

        function resetAfterPartnerReconnect() {
            guard = createReplayGuard({
                myId: '0'.repeat(32),
                expectedSid: validated.lwtSid,
                expectedSender: validated.lwtSenderId
            });
        }

        return {
            lwtTopic: validated.lwtTopic,
            verifyOfflineEnvelope,
            resetAfterPartnerReconnect
        };
    }

    return {
        PROTOCOL_VERSION,
        PAIRING_TTL_MS,
        REPLAY_WINDOW_SIZE,
        MAX_TEXT_LENGTH,
        MAX_FILE_LABEL_LENGTH,
        MAX_IMAGE_DATA_URL_LENGTH,
        MAX_ENVELOPE_BYTES,
        FILE_CHUNK_RAW_BYTES,
        MAX_FILE_SIZE_BYTES,
        MAX_FILE_CHUNKS,
        ALLOWED_IMAGE_MIMES,
        generateRandomId,
        base64UrlEncode,
        base64UrlDecode,
        bytesToBase64,
        base64ToBytes,
        sha256Hex,
        sanitizeFileName,
        sanitizeMimeType,
        validateBrokerUrl,
        assembleAndVerifyFile,
        generateIdentityKeyPair,
        computeIdentityFingerprint,
        signIdentityProof,
        verifyIdentityProof,
        encryptHistoryWithPassphrase,
        decryptHistoryWithPassphrase,
        generatePairingSecret,
        parsePairingInput,
        derivePairingMaterial,
        generateEphemeralKeyPair,
        computeCommitment,
        verifyCommitment,
        deriveSessionMaterial,
        createReplayGuard,
        validateImageContent,
        validateInnerMessage,
        encryptEnvelope,
        decryptEnvelope,
        createLwtRecord,
        createLwtVerifier,
        createHostController,
        createGuestController
    };
});

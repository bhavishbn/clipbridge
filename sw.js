'use strict';

const CACHE_NAME = 'clipbridge-shell-v1';
const SHARE_TTL_MS = 2 * 60 * 1000;
const ALLOWED_SHARE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_SHARE_RAW_IMAGE_BYTES = 268 * 1024;

const PRECACHE_REL_PATHS = [
    './',
    './index.html',
    './styles.css',
    './app.js',
    './security.js',
    './src/crypto.js',
    './src/network.js',
    './src/clipboard.js',
    './src/scanner.js',
    './src/ui.js',
    './manifest.json',
    './vendor/mqtt.min.js',
    './vendor/qrcode.min.js',
    './vendor/jsQR.js',
    './assets/icon.svg',
    './assets/icon-192.png',
    './assets/icon-512.png',
    './assets/icon-maskable-512.png'
];

// Ephemeral in-memory buffer for Android share_target POST (never persisted to Cache/disk)
let pendingShare = null;

function scopeUrl(relPath) {
    return new URL(relPath, self.registration.scope).href;
}

function arrayBufferToDataUrl(buffer, mimeType) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return `data:${mimeType};base64,${btoa(binary)}`;
}

async function handleShareTargetPost(request) {
    try {
        const formData = await request.formData();
        const title = String(formData.get('title') || '').trim();
        const text = String(formData.get('text') || '').trim();
        const url = String(formData.get('url') || '').trim();
        const media = formData.get('media');

        const textParts = [title, text, url].filter((part, idx, arr) => part.length > 0 && arr.indexOf(part) === idx);
        const combinedText = textParts.join('\n');

        let shareItem = {
            createdAt: Date.now(),
            type: null,
            data: null,
            mimeType: null,
            error: null
        };

        if (media && typeof media === 'object' && typeof media.arrayBuffer === 'function' && media.size > 0) {
            if (!ALLOWED_SHARE_IMAGE_MIMES.has(media.type)) {
                shareItem.error = `Unsupported shared image type (${media.type || 'unknown'}). Supported: PNG, JPEG, WebP, GIF.`;
            } else if (media.size > MAX_SHARE_RAW_IMAGE_BYTES) {
                shareItem.error = `Shared image is too large (${Math.ceil(media.size / 1024)} KB; max ~270 KB raw so encrypted payload stays under 500 KB).`;
            } else {
                const buf = await media.arrayBuffer();
                shareItem.type = 'image';
                shareItem.mimeType = media.type;
                shareItem.data = arrayBufferToDataUrl(buf, media.type);
            }
        } else if (combinedText.length > 0) {
            shareItem.type = 'text';
            shareItem.data = combinedText;
        } else {
            shareItem.error = 'No shareable text, link, or image was received.';
        }

        pendingShare = shareItem;
    } catch (_err) {
        pendingShare = {
            createdAt: Date.now(),
            type: null,
            data: null,
            mimeType: null,
            error: 'Failed to read shared content.'
        };
    }

    return Response.redirect(scopeUrl('./?shared=1'), 303);
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(PRECACHE_REL_PATHS.map((p) => scopeUrl(p))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'consume-share') return;
    const port = event.ports && event.ports[0];
    let item = pendingShare;
    pendingShare = null;
    if (item && Date.now() - item.createdAt > SHARE_TTL_MS) {
        item = null;
    }
    if (port) {
        port.postMessage(item);
    }
});

self.addEventListener('fetch', (event) => {
    const reqUrl = new URL(event.request.url);
    if (reqUrl.origin !== self.location.origin) {
        return;
    }

    const shareUrl = new URL('./share-target', self.registration.scope);
    if (event.request.method === 'POST' && reqUrl.pathname === shareUrl.pathname) {
        event.respondWith(handleShareTargetPost(event.request));
        return;
    }

    if (event.request.method !== 'GET') {
        return;
    }

    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request)
                .catch(() => caches.match(scopeUrl('./index.html')))
                .then((resp) => resp || caches.match(scopeUrl('./')))
        );
        return;
    }

    const canonicalUrl = `${reqUrl.origin}${reqUrl.pathname}`;
    const allowedUrls = new Set(PRECACHE_REL_PATHS.map((p) => scopeUrl(p)));
    if (!allowedUrls.has(canonicalUrl)) {
        return;
    }

    event.respondWith(
        caches.match(canonicalUrl).then((cached) => {
            if (cached) {
                return cached;
            }
            return fetch(event.request).then((networkResp) => {
                if (networkResp && networkResp.ok) {
                    const clone = networkResp.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(canonicalUrl, clone));
                }
                return networkResp;
            });
        })
    );
});

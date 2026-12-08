# Clipbridge (E2EE)

End-to-end encrypted peer-to-peer clipboard and file synchronization across web browsers, mobile PWAs, and desktop (Electron), using vanilla JavaScript, Web Crypto, and MQTT over WebSockets.

Built on the original Clipbridge project by **[Bhavish49](https://github.com/Bhavish49)**, licensed under the [MIT License](LICENSE).

---

## Architecture

```mermaid
flowchart LR
    subgraph ClientA["Device A (Browser / PWA / Electron)"]
        UI_A["app.js + src/ui.js + src/scanner.js"]
        CLIP_A["src/clipboard.js (Read / Write / Chunked Files)"]
        SEC_A["security.js + src/crypto.js (ECDH P-256, HKDF, AES-GCM, ECDSA)"]
        NET_A["src/network.js + vendor/mqtt.min.js"]
        UI_A --> CLIP_A --> SEC_A --> NET_A
    end

    subgraph Relay["Untrusted MQTT over WebSocket Broker"]
        BROKER["wss://broker.emqx.io:8084/mqtt\nor Self-Hosted Mosquitto (wss://)"]
    end

    subgraph ClientB["Device B (Browser / PWA / Electron)"]
        NET_B["src/network.js + vendor/mqtt.min.js"]
        SEC_B["security.js + src/crypto.js"]
        CLIP_B["src/clipboard.js"]
        UI_B["app.js + src/ui.js"]
        NET_B --> SEC_B --> CLIP_B --> UI_B
    end

    NET_A <-->|"AES-256-GCM ciphertext only\n(opaque hashed/random topic IDs)"| BROKER
    BROKER <-->|"AES-256-GCM ciphertext only\n+ Encrypted Last Will"| NET_B
```

### Runtime Modules

| File                                                                              | Responsibility                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [index.html](index.html) & [styles.css](styles.css)                               | App shell, strict CSP meta tag, light/dark CSS tokens, WCAG contrast & reduced motion                                                                                                                                                                                                      |
| [security.js](security.js)                                                        | UMD security core: 256-bit pairing secrets, ECDH P-256 + HKDF-SHA-256 key derivation, commit-then-reveal 6-digit SAS, AES-256-GCM envelope AEAD + AAD + replay guard, strict schema validation, LWT records, ECDSA identity proofs, PBKDF2 persisted history crypto, broker URL validation |
| [src/crypto.js](src/crypto.js)                                                    | IndexedDB non-extractable ECDSA P-256 device identity keypair, image visual SHA-256 deduplication, trusted device & encrypted history storage adapters                                                                                                                                     |
| [src/network.js](src/network.js)                                                  | MQTT-over-WebSocket manager (`mqtt@5.17.0`), encrypted Last Will registration, QoS-1 subscription restore on reconnect, 10 s publish acknowledgment timeout, broker config storage                                                                                                         |
| [src/clipboard.js](src/clipboard.js)                                              | Browser & Electron IPC clipboard read/write, MIME/size checks, chunked encrypted file transfer (`192 KB` raw chunks, `10 MB` cap, full SHA-256 verification)                                                                                                                               |
| [src/scanner.js](src/scanner.js)                                                  | Camera QR scanner using native `BarcodeDetector` with vendored `jsQR@1.4.0` canvas & image upload fallback                                                                                                                                                                                 |
| [src/ui.js](src/ui.js)                                                            | Light/dark theme switcher, single-stroke SVG icon rendering, accessible modal focus trap, live status/toast notifications, empty/loading/error views, history search & pin controls                                                                                                        |
| [app.js](app.js)                                                                  | Top-level session coordinator wiring pairing lifecycle, heartbeat/LWT timers, Electron desktop tray/shortcuts actions, and UI events                                                                                                                                                       |
| [electron/main.js](electron/main.js) & [electron/preload.js](electron/preload.js) | Sandboxed Electron host (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`), authorized `contextBridge` API, system tray, global shortcuts, login auto-launch                                                                                                            |
| [sw.js](sw.js) & [manifest.json](manifest.json)                                   | Relative subpath PWA shell cache (`./`), offline navigation fallback, and ephemeral in-memory Android `share_target` handler                                                                                                                                                               |

---

## Threat Model

Clipbridge treats the MQTT broker and network path as **untrusted adversaries**. All pairing control frames, clipboard text, images, file chunks, heartbeats, and MQTT Last Will payloads are authenticated and encrypted client-side before leaving the browser or Electron renderer.

### What Is Protected

- **Relay / Broker Confidentiality & Tampering:** The broker only sees opaque topic identifiers (`clipbridge/v1/p|s|w/<hex>`) and AES-256-GCM envelopes with AAD binding `(v, topic, sid, sender, seq)`. Any modification fails GCM tag verification before JSON parsing.
- **Passive Key Capture & MITM Key Substitution:** Session keys are derived via `HKDF-SHA-256(ECDH(P-256) || pairingSecret, transcriptHash)` bound by a commit-then-reveal commitment (`commitG`) and mutually confirmed 6-digit SAS code. Clipboard data is strictly blocked by `createHostController`/`createGuestController` until both sides confirm.
- **Replay, Reflection, and Extra Devices:** Each controller enforces strict monotonic per-sender `seq` checks with a sliding replay window (`REPLAY_WINDOW_SIZE = 64`), rejects messages reflected back from its own `senderId`, caps sessions at two devices (`third_device_rejected`), and expires/rotates 256-bit pairing secrets after `5 minutes`, rejection, mismatch, or disconnect.
- **XSS & Renderer Isolation:** Received clipboard/file payloads are rendered via `textContent` and `createElement` (zero `innerHTML`), validated against strict payload allowlists (`image/png`, `image/jpeg`, `image/webp`, `image/gif`; SVG rejected), and isolated behind CSP (`script-src 'self'`, `object-src 'none'`) and Electron `sandbox: true` + `contextIsolation: true`.

### What Is NOT Protected

1. **Broker Metadata:**
   Any MQTT broker (including the default `wss://broker.emqx.io:8084/mqtt`) observes client IP addresses, TLS/WebSocket connection timestamps, opaque topic names (`clipbridge/v1/...`), online/offline transitions (when Last Will fires), packet frequency, and approximate ciphertext byte sizes. If broker metadata sensitivity matters, run your own TLS-terminated Mosquitto broker via **Relay Broker & Self-Hosting**.
2. **A Compromised Endpoint Device:**
   If either paired device has malware, a malicious browser extension, keylogger, OS root/admin compromise, or rogue background clipboard utility, the attacker can read plaintext directly from the OS clipboard, capture the local history passphrase, or abuse renderer access to IndexedDB-stored non-extractable keys.
3. **A Compromised Web Host / Serving Origin:**
   When using the web app or online PWA, the browser downloads HTML, CSS, and JavaScript from the web host. A compromised static host (or malicious update pushed to the origin) could serve modified client code to future page loads and bypass client-side guarantees. Users requiring pinned binary trust should run the verified local Electron build or inspect local files served via `server.js`.
4. **Weak Local Persistence Passphrases & Transient URL Fragments:**
   Encrypted local history storage is off by default; when enabled, security against offline cracking depends on the user's passphrase (`PBKDF2-SHA-256`, `310,000` iterations). Pairing links place the 256-bit secret in the `#k=` URL fragment so it is not sent in HTTP requests, though it remains briefly visible in QR screenshots or clipboard history before `history.replaceState` strips the hash on load.

---

## Trusted-Device Reconnect & Revocation

1. **Identity Binding Inside Handshake:**
   Both peers generate an ECDSA P-256 keypair stored in IndexedDB (`clipbridge_identity_v1`). Inside `pair_confirm`, each peer signs the session `transcriptHash` with its ECDSA key (`signIdentityProof`) and sends `{ identityPubSpki, identitySig }`. The receiver verifies `verifyIdentityProof` before pairing finalizes and derives the peer's SHA-256 fingerprint (`TRUSTED_STORAGE_KEY`).
2. **Trusted Reconnect Semantics:**
    - **Within an active session (network drop):** When a WebSocket drops temporarily (`offline` -> `connect`), `src/network.js` resubscribes to the active `sessionTopic` and `lwtTopic`, and sends fresh monotonic `heartbeat` and `lwt_register` frames (`seq` strictly incrementing). Any replayed `lwt_register`, `heartbeat`, `lwt_offline`, or `pair_confirm` packet from before the drop is rejected by `replayGuard`.
    - **Across new sessions:** Trust records store public verification identities (`fingerprint`, `publicSpki`, `label`), **not** static encryption keys. Remembered peers still require a fresh ephemeral 256-bit pairing secret + ECDH P-256 + commit-then-reveal + 6-digit SAS confirmation before clipboard syncing can begin, recognizing verified peers with a trusted badge.
3. **Revocation:**
   Clicking **Revoke** removes the peer from `localStorage` (`clipbridge_trusted_devices_v1`). If that peer is currently connected, `revokeTrustedDevice` immediately sends an encrypted `disconnect`, calls `ctrl.disconnect()` -> `rotatePairing('revoked')` (wiping session keys, session replay guards, and retiring both `sessionTopic` and the old `pairingTopic`), and returns Host to waiting state with a new 256-bit pairing code. Subsequent frames from the revoked peer on retired topics return `unknown_topic`.

---

## Screenshots

| Pairing Screen (Dark)                       | Pairing Screen (Light)                             |
| ------------------------------------------- | -------------------------------------------------- |
| ![Pairing UI Dark](screenshots/main-ui.png) | ![Pairing UI Light](screenshots/main-ui-light.png) |

| Mutual 6-Digit SAS Verification           | Paired Clipboard Workspace                     | Mobile Layout                           |
| ----------------------------------------- | ---------------------------------------------- | --------------------------------------- |
| ![Verify SAS](screenshots/verify-sas.png) | ![Paired Sync](screenshots/clipboard-sync.png) | ![Mobile UI](screenshots/mobile-ui.png) |

---

## Setup & Usage

### 1. Hosted Web App / PWA

Open the GitHub Pages deployment, pair two devices using the QR code or `#k=` link, verify the 6-digit SAS code on both screens, and click **Install App** (or Add to Home Screen) to install the offline-capable PWA.

### 2. Local Web Server (Node HTTPS or PowerShell)

```bash
# HTTPS server on https://localhost:8443 (generates .cert/ via OpenSSL; serves public files only)
npm start
```

Or on Windows PowerShell:

```powershell
.\start-server.ps1 -Port 8080
```

Both servers restrict responses strictly to allowlisted public files (`index.html`, `styles.css`, `app.js`, `security.js`, `src/*.js`, `sw.js`, `manifest.json`, `assets/*`, `vendor/*`), block path traversal/`.cert/`/`server.js`, omit wildcard CORS headers, and enforce strict CSP headers.

### 3. Desktop App (Electron)

```bash
cd electron
npm install
npm start          # Run desktop app in development
npm run build:win  # Build Windows NSIS installer (electron/dist/)
npm run build:mac  # Build macOS .dmg (on macOS)
npm run build:linux # Build Linux AppImage / .deb
```

### 4. Self-Hosting an MQTT Relay Broker

Create `mosquitto.conf` behind a TLS reverse proxy (Caddy/Nginx) for `wss://`:

```conf
listener 8084
protocol websockets
allow_anonymous true
```

Run Eclipse Mosquitto and configure the URL inside **Relay Broker & Self-Hosting**:

```bash
docker run -d --name clipbridge-mqtt -p 8084:8084 \
  -v $(pwd)/mosquitto.conf:/mosquitto/config/mosquitto.conf eclipse-mosquitto:2
```

---

## Testing, Linting & CI

```bash
npm install               # Install ESLint, Prettier, and Playwright devDependencies
npm run lint              # Run ESLint across app, modules, Electron, and tests
npm run format:check      # Check Prettier formatting
npm test                  # Run Node unit & static security tests (crypto, protocol, server, UI/config)
npm run test:e2e          # Run Playwright two-device E2E spec (pairing, ciphertext wire check, XSS, file transfer, revoke)
```

Individual E2E verification runners (committed in [tests/e2e](tests/e2e)):

- `npm run test:verify:browser` — Full CDP two-device test (E2EE, XSS, echo/heartbeat, LWT reconnect, image limits, publish timeout, pause/rotate)
- `npm run test:verify:phase4` — Multi-chunk file transfer, search/pin/clear, PBKDF2 history persistence & unlock, trusted revoke, broker validation
- `npm run test:verify:pwa` — Subpath Service Worker offline shell, Android Share Target POST, `jsQR` fallback
- `npm run test:verify:phase5` — Dark/light contrast (`>= 4.5:1`), modal focus trap, `prefers-reduced-motion`, mobile layout
- `npm run test:verify:ps1` — PowerShell server allowlist and path-traversal checks (Windows)
- `npm run test:verify:electron` & `npm run test:verify:desktop-pair` — Electron dev/packaged `file://` verification and Desktop <-> Chrome pairing

GitHub Actions workflows:

- [.github/workflows/deploy.yml](.github/workflows/deploy.yml): Runs `lint`, `format:check`, `npm test`, and Playwright `test:e2e` on PRs and pushes to `main`, staging only public web files into GitHub Pages.
- [.github/workflows/release.yml](.github/workflows/release.yml): On `v*` tags, runs the full test suite and builds Windows, macOS, and Linux installers before publishing a GitHub Release.

---

## Known Limitations

- **Browser Background Clipboard Restrictions:** Modern web browsers (especially iOS/Android) restrict silent clipboard polling when unfocused; use **Send Clipboard**, the text box, Android Share Target, or the desktop app for background auto-sync.
- **Broker Message Cap:** Encrypted envelopes are capped under `500 KB` (`~270 KB` raw clipboard image limit) to stay reliably within public `broker.emqx.io` WebSocket packet limits (`1 MB` max). Standalone files transfer in `192 KB` encrypted chunks up to `10 MB`.
- **Single Active Pair:** A pairing room intentionally enforces a two-device cap (`third_device_rejected`).

---

## Original Author & Upgrades Added

- **Original Author:** **[Bhavish49](https://github.com/Bhavish49)** created the initial Clipbridge vanilla JS clipboard sync web app, Electron wrapper skeleton, `server.js`, and PowerShell launcher.
- **Upgrades Added (Phases 1–6):**
    - **Phase 1 (Security):** Client-side E2EE (`HKDF-SHA-256` + `ECDH P-256` + `AES-256-GCM`), commit-then-reveal mutual 6-digit SAS verification, 256-bit `#k=` URL-fragment secrets with 5-minute TTL/rotation, 2-device session enforcement, monotonic sequence replay/reflection guard, safe DOM rendering & strict schema/MIME/size validation (`< 500 KB` envelopes), CSP + pinned vendored dependencies (`mqtt@5.17.0`, `qrcodejs@1.0.0`), hardened Electron `sandbox`/`contextIsolation`/`preload.js`, server file allowlists + traversal blocks + removal of wildcard CORS, Pause Sync, and opt-in Auto-Send.
    - **Phase 2 (Reliability & Desktop Parity):** Encrypted MQTT Last Will disconnect detection, session resubscription & reconnect recovery, 20 s/90 s background-safe heartbeat, image/text echo suppression, Electron focused+unfocused clipboard watching & hosted QR links, `assets/icon.png` + repaired `electron/package.json` Windows installer build.
    - **Phase 3 (PWA & Mobile):** Scope-relative `sw.js` & `manifest.json` for subpaths, PNG icons (`192`, `512`, maskable `512`), offline shell fallback, Android `share_target` support, vendored `jsQR@1.4.0` scanner fallback + image upload scan, and one-tap Send/Copy mobile workflow.
    - **Phase 4 (Features):** Chunked SHA-256-verified encrypted file transfers (`<= 10 MB`), ECDSA P-256 trusted device remembering & immediate revoke disconnect, history search/pin/delete/clear with opt-in PBKDF2-encrypted local storage, Electron system tray/global shortcuts/launch-at-startup, and configurable `wss://` broker settings with Mosquitto self-hosting guide.
    - **Phase 5 (UI/UX & Accessibility):** Light and dark themes honoring `prefers-color-scheme`, WCAG AA contrast, single-stroke inline SVGs (no emoji icons), keyboard navigation & modal focus trap, ARIA live status/toast/alert regions, `prefers-reduced-motion`, and explicit loading/empty/error states.
    - **Phase 6 (Modularity, Testing & CI):** Modularized `app.js` into `src/{crypto,network,clipboard,scanner,ui}.js` working under `file://`/CSP/SW/Electron/Pages, added MIT `LICENSE`, ESLint + Prettier, revocation & replay-reconnect security tests, Playwright two-device E2E spec, committed cross-platform E2E suite, threat model documentation with live screenshots, and CI/release workflows.

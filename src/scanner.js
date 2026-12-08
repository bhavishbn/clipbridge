(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ClipbridgeScanner = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function createScannerController(opts) {
        const {
            sec,
            scanBtn,
            stopScanBtn,
            scannerPanel,
            scannerVideo,
            scannerHint,
            qrImageBtn,
            qrImageInput,
            onPairingCode
        } = opts;

        let cameraStream = null;
        let scanFrame = null;
        let scannerCanvas = null;

        async function decodeQrFromImageSource(source, width, height, nativeDetector) {
            if (nativeDetector) {
                try {
                    const codes = await nativeDetector.detect(source);
                    if (codes.length && codes[0].rawValue) {
                        return codes[0].rawValue;
                    }
                } catch (_err) {}
            }
            if (typeof window.jsQR === 'function' && width > 0 && height > 0) {
                if (!scannerCanvas) {
                    scannerCanvas = document.createElement('canvas');
                }
                const maxDim = 960;
                const scale = Math.min(1, maxDim / Math.max(width, height));
                const w = Math.max(1, Math.round(width * scale));
                const h = Math.max(1, Math.round(height * scale));
                scannerCanvas.width = w;
                scannerCanvas.height = h;
                const ctx = scannerCanvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                    ctx.drawImage(source, 0, 0, w, h);
                    const imgData = ctx.getImageData(0, 0, w, h);
                    const decoded = window.jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
                    if (decoded && decoded.data) {
                        return decoded.data;
                    }
                }
            }
            return null;
        }

        function stop() {
            if (scanFrame) cancelAnimationFrame(scanFrame);
            scanFrame = null;
            if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
            cameraStream = null;
            scannerVideo.srcObject = null;
            scannerPanel.classList.add('hidden');
            scanBtn.setAttribute('aria-expanded', 'false');
        }

        async function handleDecodedQrText(scanned) {
            try {
                const parsed = sec.parsePairingInput(scanned);
                stop();
                await onPairingCode(parsed.pairingCode);
                return true;
            } catch (_e) {
                scannerHint.textContent = 'That QR code is not a valid Clipbridge pairing link.';
                return false;
            }
        }

        async function start() {
            const hasNative = 'BarcodeDetector' in window;
            const hasFallback = typeof window.jsQR === 'function';
            scannerPanel.classList.remove('hidden');
            scanBtn.setAttribute('aria-expanded', 'true');
            if (!hasNative && !hasFallback) {
                scannerHint.textContent = 'QR scanning is unavailable here. Paste the #k= link or pairing code.';
                return;
            }
            scannerHint.textContent = 'Starting camera...';
            try {
                cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
                scannerVideo.srcObject = cameraStream;
                scannerHint.textContent = hasNative
                    ? "Point your camera at the other device's QR code."
                    : 'Point your camera at the QR code (using compatibility scanner), or choose Scan QR Image.';
                await scannerVideo.play();
                const nativeDetector = hasNative ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
                const scan = async () => {
                    if (!cameraStream) return;
                    if (scannerVideo.readyState >= 2 && scannerVideo.videoWidth > 0) {
                        const rawValue = await decodeQrFromImageSource(
                            scannerVideo,
                            scannerVideo.videoWidth,
                            scannerVideo.videoHeight,
                            nativeDetector
                        );
                        if (rawValue && (await handleDecodedQrText(rawValue))) {
                            return;
                        }
                    }
                    scanFrame = requestAnimationFrame(scan);
                };
                scanFrame = requestAnimationFrame(scan);
            } catch (_err) {
                scannerHint.textContent = 'Could not open camera. Use Scan QR Image or paste the #k= pairing link.';
            }
        }

        if (qrImageBtn && qrImageInput) {
            qrImageBtn.addEventListener('click', () => {
                qrImageInput.click();
            });
        }

        if (qrImageInput) {
            qrImageInput.addEventListener('change', async (ev) => {
                const file = ev.target.files && ev.target.files[0];
                qrImageInput.value = '';
                if (!file) return;
                const objectUrl = URL.createObjectURL(file);
                try {
                    const img = new Image();
                    await new Promise((resolve, reject) => {
                        img.onload = resolve;
                        img.onerror = reject;
                        img.src = objectUrl;
                    });
                    const nativeDetector =
                        'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
                    const rawValue = await decodeQrFromImageSource(
                        img,
                        img.naturalWidth,
                        img.naturalHeight,
                        nativeDetector
                    );
                    if (!rawValue) {
                        scannerHint.textContent = 'No QR code found in that image.';
                        return;
                    }
                    await handleDecodedQrText(rawValue);
                } catch (_err) {
                    scannerHint.textContent = 'Could not read QR code from that image.';
                } finally {
                    URL.revokeObjectURL(objectUrl);
                }
            });
        }

        scanBtn.addEventListener('click', start);
        stopScanBtn.addEventListener('click', stop);
        window.addEventListener('pagehide', stop);

        return {
            start,
            stop,
            decodeQrFromImageSource
        };
    }

    return {
        createScannerController
    };
});

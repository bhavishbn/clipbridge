(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ClipbridgeClipboard = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    function base64ToBlob(sec, dataUrl, mimeType) {
        sec.validateImageContent(mimeType, dataUrl);
        const commaIdx = dataUrl.indexOf(',');
        const byteCharacters = atob(dataUrl.slice(commaIdx + 1));
        const byteArray = new Uint8Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
            byteArray[i] = byteCharacters.charCodeAt(i);
        }
        return new Blob([byteArray], { type: mimeType });
    }

    async function convertImageDataUrlToPngBlob(dataUrl) {
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = dataUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return new Promise((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (blob) resolve(blob);
                else reject(new Error('Failed to convert image to PNG'));
            }, 'image/png');
        });
    }

    async function readClipboardContent(opts) {
        const { sec, desktopApi } = opts;
        if (desktopApi && desktopApi.readClipboard) {
            const desktopContent = await desktopApi.readClipboard();
            if (!desktopContent) return null;
            if (desktopContent.type === 'image_oversized') {
                throw new Error(
                    `Image is too large (${Math.ceil(desktopContent.sizeBytes / 1024)} KB; max ~270 KB raw so encrypted payload stays under 500 KB)`
                );
            }
            if (desktopContent.type === 'image') {
                sec.validateImageContent(desktopContent.mimeType, desktopContent.data);
            }
            return desktopContent;
        }

        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
            const imageType = item.types.find((type) => sec.ALLOWED_IMAGE_MIMES.includes(type));
            if (imageType) {
                const blob = await item.getType(imageType);
                if (blob.size > sec.MAX_IMAGE_DATA_URL_LENGTH) {
                    throw new Error(
                        `Image is too large (${Math.ceil(blob.size / 1024)} KB; max ~270 KB raw so encrypted payload stays under 500 KB)`
                    );
                }
                const base64 = await blobToBase64(blob);
                sec.validateImageContent(imageType, base64);
                return {
                    type: 'image',
                    data: base64,
                    mimeType: imageType
                };
            }
            const unsupportedImage = item.types.find((type) => type.startsWith('image/'));
            if (unsupportedImage) {
                throw new Error(
                    `Unsupported clipboard image format (${unsupportedImage}). Supported: PNG, JPEG, WebP, GIF.`
                );
            }
            const fileType = item.types.find((type) => type === 'application/x-webkit-file-list');
            if (fileType) {
                return {
                    type: 'file',
                    data: 'Use Send File or drag-and-drop to transfer files'
                };
            }
        }

        const text = await navigator.clipboard.readText();
        if (text) {
            return {
                type: 'text',
                data: text
            };
        }
        return null;
    }

    async function writeToClipboard(opts) {
        const { sec, desktopApi, content, onNotify } = opts;
        try {
            if (content.type === 'text') {
                if (desktopApi && desktopApi.writeClipboardText) {
                    await desktopApi.writeClipboardText(content.data);
                } else {
                    await navigator.clipboard.writeText(content.data);
                }
                onNotify('Received encrypted text');
                return;
            }
            if (content.type === 'image') {
                sec.validateImageContent(content.mimeType, content.data);
                if (desktopApi && desktopApi.writeClipboardImage) {
                    await desktopApi.writeClipboardImage(content.data);
                    onNotify('Received encrypted image');
                    return;
                }
                if (content.mimeType === 'image/gif') {
                    onNotify('Browser clipboard does not preserve GIFs — image saved in history (use Download)');
                    return;
                }
                const blob =
                    content.mimeType === 'image/png'
                        ? base64ToBlob(sec, content.data, 'image/png')
                        : await convertImageDataUrlToPngBlob(content.data);
                await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                onNotify('Received encrypted image');
                return;
            }
            if (content.type === 'file') {
                onNotify('Use the Download button on the file in history');
            }
        } catch (err) {
            if (err && err.name === 'NotAllowedError') {
                onNotify('Clipboard write blocked while unfocused — click Copy in history');
            } else {
                onNotify('Could not write to clipboard — item saved in history (click Copy)');
            }
        }
    }

    function downloadImage(sec, base64Data, mimeType, onNotify) {
        try {
            sec.validateImageContent(mimeType, base64Data);
        } catch (err) {
            onNotify(err.message || 'Invalid image');
            return;
        }
        const ext = mimeType.split('/')[1];
        const link = document.createElement('a');
        link.href = base64Data;
        link.download = `clipboard-image-${Date.now()}.${ext}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        onNotify('Image downloaded!');
    }

    function downloadFileItem(item, onNotify) {
        if (!item.objectUrl) {
            onNotify('File blob is only available in the session where it was transferred');
            return;
        }
        const link = document.createElement('a');
        link.href = item.objectUrl;
        link.download = item.fileName || 'download.bin';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    function createFileTransferManager(opts) {
        const {
            sec,
            getActiveController,
            publishPacket,
            isReady,
            isPaused,
            onProgress,
            onHideProgress,
            onNotify,
            onFileReady
        } = opts;

        let activeOutboundTransfer = null;
        const inboundTransfers = new Map();

        function clearAll() {
            if (activeOutboundTransfer) {
                activeOutboundTransfer.cancelled = true;
                activeOutboundTransfer = null;
            }
            inboundTransfers.clear();
            onHideProgress();
        }

        function cancelOutbound() {
            if (activeOutboundTransfer) {
                activeOutboundTransfer.cancelled = true;
            }
        }

        async function sendFile(file) {
            if (!file) return;
            if (isPaused()) {
                onNotify('Sync is paused. Resume sync to send files.');
                return;
            }
            if (!isReady()) {
                onNotify('Not connected to verified partner');
                return;
            }
            if (activeOutboundTransfer) {
                onNotify('A file transfer is already in progress');
                return;
            }
            if (file.size === 0) {
                onNotify('Cannot send an empty file');
                return;
            }
            if (file.size > sec.MAX_FILE_SIZE_BYTES) {
                onNotify(`File exceeds ${Math.floor(sec.MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB limit`);
                return;
            }

            const fileName = sec.sanitizeFileName(file.name);
            const mimeType = sec.sanitizeMimeType(file.type);
            const transferId = sec.generateRandomId(16);
            const rawBytes = new Uint8Array(await file.arrayBuffer());
            const totalBytes = rawBytes.length;
            const totalChunks = Math.ceil(totalBytes / sec.FILE_CHUNK_RAW_BYTES);
            const sha256Hex = await sec.sha256Hex(rawBytes);

            activeOutboundTransfer = { transferId, cancelled: false };
            onProgress(`Sending ${fileName} (0%)...`, 0);

            const ctrl = getActiveController();
            try {
                const startPkt = await ctrl.sendSessionMessage({
                    v: sec.PROTOCOL_VERSION,
                    type: 'file_start',
                    transferId,
                    fileName,
                    mimeType,
                    totalBytes,
                    totalChunks,
                    sha256Hex
                });
                await publishPacket(startPkt);

                for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
                    if (!activeOutboundTransfer || activeOutboundTransfer.cancelled || isPaused() || !isReady()) {
                        try {
                            const cancelPkt = await ctrl.sendSessionMessage({
                                v: sec.PROTOCOL_VERSION,
                                type: 'file_cancel',
                                transferId,
                                reason: 'cancelled'
                            });
                            await publishPacket(cancelPkt);
                        } catch (_e) {}
                        onNotify('File transfer cancelled');
                        return;
                    }
                    const start = chunkIndex * sec.FILE_CHUNK_RAW_BYTES;
                    const end = Math.min(start + sec.FILE_CHUNK_RAW_BYTES, totalBytes);
                    const dataB64 = sec.bytesToBase64(rawBytes.subarray(start, end));
                    const chunkPkt = await ctrl.sendSessionMessage({
                        v: sec.PROTOCOL_VERSION,
                        type: 'file_chunk',
                        transferId,
                        chunkIndex,
                        dataB64
                    });
                    await publishPacket(chunkPkt);
                    const pct = Math.round(((chunkIndex + 1) / totalChunks) * 100);
                    onProgress(`Sending ${fileName} (${pct}%)...`, pct);
                }

                const blob = new Blob([rawBytes], { type: mimeType });
                const objectUrl = URL.createObjectURL(blob);
                onFileReady(
                    {
                        type: 'file',
                        data: fileName,
                        fileName,
                        mimeType,
                        totalBytes,
                        objectUrl
                    },
                    'sent'
                );
                onNotify(`Sent encrypted file: ${fileName}`);
            } catch (err) {
                onNotify(err.message || 'File transfer failed');
            } finally {
                activeOutboundTransfer = null;
                if (inboundTransfers.size === 0) {
                    onHideProgress();
                }
            }
        }

        async function handleIncoming(msg) {
            if (msg.type === 'file_start') {
                if (inboundTransfers.size >= 2) {
                    onNotify('Too many concurrent file transfers');
                    return;
                }
                inboundTransfers.set(msg.transferId, {
                    fileName: msg.fileName,
                    mimeType: msg.mimeType,
                    totalBytes: msg.totalBytes,
                    totalChunks: msg.totalChunks,
                    sha256Hex: msg.sha256Hex,
                    chunks: new Array(msg.totalChunks),
                    receivedCount: 0,
                    receivedBytes: 0
                });
                onProgress(`Receiving ${msg.fileName} (0%)...`, 0);
                return;
            }

            if (msg.type === 'file_cancel') {
                if (inboundTransfers.delete(msg.transferId)) {
                    if (inboundTransfers.size === 0 && !activeOutboundTransfer) {
                        onHideProgress();
                    }
                    onNotify('Partner cancelled file transfer');
                }
                return;
            }

            if (msg.type === 'file_chunk') {
                const transfer = inboundTransfers.get(msg.transferId);
                if (!transfer) return;
                if (msg.chunkIndex >= transfer.totalChunks || transfer.chunks[msg.chunkIndex]) {
                    return;
                }
                const chunkBytes = sec.base64ToBytes(msg.dataB64);
                if (transfer.receivedBytes + chunkBytes.length > transfer.totalBytes) {
                    inboundTransfers.delete(msg.transferId);
                    onHideProgress();
                    onNotify('File transfer aborted: size mismatch');
                    return;
                }
                transfer.chunks[msg.chunkIndex] = chunkBytes;
                transfer.receivedCount += 1;
                transfer.receivedBytes += chunkBytes.length;

                const pct = Math.round((transfer.receivedCount / transfer.totalChunks) * 100);
                onProgress(`Receiving ${transfer.fileName} (${pct}%)...`, pct);

                if (transfer.receivedCount === transfer.totalChunks) {
                    inboundTransfers.delete(msg.transferId);
                    if (!activeOutboundTransfer && inboundTransfers.size === 0) {
                        onHideProgress();
                    }
                    try {
                        const combined = await sec.assembleAndVerifyFile({
                            expectedBytes: transfer.totalBytes,
                            expectedSha256Hex: transfer.sha256Hex,
                            chunks: transfer.chunks
                        });
                        const blob = new Blob([combined], { type: transfer.mimeType });
                        const objectUrl = URL.createObjectURL(blob);
                        onFileReady(
                            {
                                type: 'file',
                                data: transfer.fileName,
                                fileName: transfer.fileName,
                                mimeType: transfer.mimeType,
                                totalBytes: transfer.totalBytes,
                                objectUrl
                            },
                            'received'
                        );
                        onNotify(`Received file: ${transfer.fileName}`);
                    } catch (err) {
                        onNotify(err.message || 'File verification failed');
                    }
                }
            }
        }

        return {
            clearAll,
            cancelOutbound,
            sendFile,
            handleIncoming
        };
    }

    return {
        blobToBase64,
        base64ToBlob,
        convertImageDataUrlToPngBlob,
        readClipboardContent,
        writeToClipboard,
        downloadImage,
        downloadFileItem,
        createFileTransferManager
    };
});

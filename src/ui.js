(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ClipbridgeUI = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const THEME_STORAGE_KEY = 'clipbridge_theme_v1';

    const COPY_ICON_PATHS = [
        { tag: 'rect', attrs: { x: '9', y: '9', width: '13', height: '13', rx: '2', ry: '2' } },
        { tag: 'path', attrs: { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' } }
    ];
    const CHECK_ICON_PATHS = [{ tag: 'polyline', attrs: { points: '20 6 9 17 4 12' } }];
    const DOWNLOAD_ICON_PATHS = [
        { tag: 'path', attrs: { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' } },
        { tag: 'polyline', attrs: { points: '7 10 12 15 17 10' } },
        { tag: 'line', attrs: { x1: '12', y1: '15', x2: '12', y2: '3' } }
    ];
    const PIN_ICON_PATHS = [
        { tag: 'line', attrs: { x1: '12', y1: '17', x2: '12', y2: '22' } },
        {
            tag: 'path',
            attrs: {
                d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z'
            }
        }
    ];
    const TRASH_ICON_PATHS = [
        { tag: 'polyline', attrs: { points: '3 6 5 6 21 6' } },
        { tag: 'path', attrs: { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' } },
        { tag: 'path', attrs: { d: 'M10 11v6' } },
        { tag: 'path', attrs: { d: 'M14 11v6' } }
    ];
    const FILE_ICON_PATHS = [
        { tag: 'path', attrs: { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' } },
        { tag: 'path', attrs: { d: 'M14 2v4a2 2 0 0 0 2 2h4' } }
    ];
    const SHIELD_CHECK_ICON_PATHS = [
        { tag: 'path', attrs: { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z' } },
        { tag: 'path', attrs: { d: 'm9 12 2 2 4-4' } }
    ];
    const INBOX_ICON_PATHS = [
        { tag: 'polyline', attrs: { points: '22 12 16 12 14 15 10 15 8 12 2 12' } },
        {
            tag: 'path',
            attrs: {
                d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z'
            }
        }
    ];
    const INFO_ICON_PATHS = [
        { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
        { tag: 'path', attrs: { d: 'M12 16v-4' } },
        { tag: 'path', attrs: { d: 'M12 8h.01' } }
    ];
    const CHECK_CIRCLE_ICON_PATHS = [
        { tag: 'path', attrs: { d: 'M22 11.08V12a10 10 0 1 1-5.93-9.14' } },
        { tag: 'polyline', attrs: { points: '22 4 12 14.01 9 11.01' } }
    ];
    const ALERT_CIRCLE_ICON_PATHS = [
        { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
        { tag: 'line', attrs: { x1: '12', x2: '12', y1: '8', y2: '12' } },
        { tag: 'line', attrs: { x1: '12', x2: '12.01', y1: '16', y2: '16' } }
    ];

    function clearElement(el) {
        while (el.firstChild) {
            el.removeChild(el.firstChild);
        }
    }

    function setInlineError(el, message) {
        if (!el) return;
        if (message) {
            el.textContent = message;
            el.classList.remove('hidden');
        } else {
            el.textContent = '';
            el.classList.add('hidden');
        }
    }

    function createSvgIcon(paths, strokeColor = 'currentColor', size = 16) {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('width', String(size));
        svg.setAttribute('height', String(size));
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', strokeColor);
        svg.setAttribute('stroke-width', '1.75');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        paths.forEach((def) => {
            const node = document.createElementNS(SVG_NS, def.tag);
            Object.entries(def.attrs).forEach(([k, v]) => node.setAttribute(k, v));
            svg.appendChild(node);
        });
        return svg;
    }

    function setButtonIcon(btn, paths, strokeColor = 'currentColor') {
        clearElement(btn);
        btn.appendChild(createSvgIcon(paths, strokeColor));
    }

    function flashCopyFeedback(btn) {
        setButtonIcon(btn, CHECK_ICON_PATHS, 'var(--success)');
        setTimeout(() => {
            setButtonIcon(btn, COPY_ICON_PATHS, 'currentColor');
        }, 1200);
    }

    function formatBytes(bytes) {
        if (!Number.isFinite(bytes)) return '';
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }

    function applyTheme(theme, els, persist = false) {
        const nextTheme = theme === 'light' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', nextTheme);
        if (els.themeColorMeta) {
            els.themeColorMeta.setAttribute('content', nextTheme === 'light' ? '#f3f5f9' : '#111827');
        }
        if (els.themeToggleBtn) {
            els.themeToggleBtn.setAttribute('aria-pressed', String(nextTheme === 'light'));
            els.themeToggleBtn.setAttribute(
                'aria-label',
                nextTheme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'
            );
        }
        if (els.themeIconSun && els.themeIconMoon && els.themeToggleText) {
            if (nextTheme === 'light') {
                els.themeIconSun.classList.add('hidden');
                els.themeIconMoon.classList.remove('hidden');
                els.themeToggleText.textContent = 'Dark';
            } else {
                els.themeIconSun.classList.remove('hidden');
                els.themeIconMoon.classList.add('hidden');
                els.themeToggleText.textContent = 'Light';
            }
        }
        if (persist) {
            try {
                localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
            } catch (_err) {}
        }
    }

    function initTheme(els) {
        let preferred = 'dark';
        try {
            const saved = localStorage.getItem(THEME_STORAGE_KEY);
            if (saved === 'light' || saved === 'dark') {
                preferred = saved;
            } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
                preferred = 'light';
            }
        } catch (_err) {
            if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
                preferred = 'light';
            }
        }
        applyTheme(preferred, els, false);
        if (els.themeToggleBtn) {
            els.themeToggleBtn.addEventListener('click', () => {
                const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
                applyTheme(current === 'light' ? 'dark' : 'light', els, true);
            });
        }
    }

    function inferStatusKind(message, connectedState, explicitKind) {
        if (explicitKind) return explicitKind;
        const lower = String(message || '').toLowerCase();
        if (
            lower.includes('error') ||
            lower.includes('failed') ||
            lower.includes('lost') ||
            (!connectedState && lower.includes('offline'))
        ) {
            return 'error';
        }
        if (lower.includes('paused') || lower.includes('disconnected')) {
            return 'paused';
        }
        if (
            !connectedState ||
            lower.includes('initializing') ||
            lower.includes('connecting') ||
            lower.includes('reconnecting') ||
            lower.includes('starting') ||
            lower.includes('checking')
        ) {
            return 'connecting';
        }
        return 'connected';
    }

    function updateStatus(els, message, connectedState, explicitKind = '') {
        els.statusText.textContent = message;
        const kind = inferStatusKind(message, connectedState, explicitKind);
        els.statusDot.className = 'status-dot';
        if (connectedState) {
            els.statusDot.classList.add('connected');
        }
        els.statusDot.classList.add(`is-${kind}`);
        if (els.statusIndicator) {
            els.statusIndicator.className = `status-indicator is-${kind}`;
        }
    }

    function inferNotificationLevel(message, level) {
        if (level && level !== 'auto') return level;
        const lower = String(message || '').toLowerCase();
        if (
            lower.includes('paused') ||
            lower.includes('lost') ||
            lower.includes('rejected') ||
            lower.includes('revoked') ||
            lower.includes('expired') ||
            lower.includes('cancelled') ||
            lower.includes('unfocused')
        ) {
            return 'warning';
        }
        if (
            lower.includes('failed') ||
            lower.includes('error') ||
            lower.includes('denied') ||
            lower.includes('timed out') ||
            lower.includes('too large') ||
            lower.includes('exceeds') ||
            lower.includes('invalid') ||
            lower.includes('incorrect') ||
            lower.includes('cannot') ||
            lower.includes('blocked') ||
            lower.includes('tampering') ||
            lower.includes('corrupt')
        ) {
            return 'error';
        }
        if (
            lower.includes('sent!') ||
            lower.includes('copied') ||
            lower.includes('active') ||
            lower.includes('installed') ||
            lower.includes('remembered') ||
            lower.includes('unlocked') ||
            lower.includes('reconnected') ||
            lower.includes('enabled') ||
            lower.includes('downloaded!')
        ) {
            return 'success';
        }
        return 'info';
    }

    function showNotification(toastRegion, message, level = 'auto') {
        const kind = inferNotificationLevel(message, level);
        const notification = document.createElement('div');
        notification.className = `notification notification--${kind}`;
        notification.setAttribute('role', kind === 'error' ? 'alert' : 'status');

        const iconPaths =
            kind === 'error'
                ? ALERT_CIRCLE_ICON_PATHS
                : kind === 'warning'
                  ? ALERT_CIRCLE_ICON_PATHS
                  : kind === 'success'
                    ? CHECK_CIRCLE_ICON_PATHS
                    : INFO_ICON_PATHS;
        const icon = createSvgIcon(iconPaths, 'currentColor', 16);
        icon.classList.add('notification-icon');

        const textSpan = document.createElement('span');
        textSpan.textContent = message;

        notification.appendChild(icon);
        notification.appendChild(textSpan);
        const host = toastRegion || document.body;
        if (toastRegion) {
            while (toastRegion.children.length >= 3) {
                toastRegion.firstElementChild.remove();
            }
        }
        host.appendChild(notification);

        setTimeout(() => {
            notification.classList.add('fade-out');
            setTimeout(() => notification.remove(), 220);
        }, 3000);
    }

    function setupDownloadModal(opts) {
        const { downloadAppBtn, downloadModal, closeModal } = opts;
        let modalReturnFocusEl = null;

        function getModalFocusableElements() {
            return Array.from(
                downloadModal.querySelectorAll(
                    'a[href], button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'
                )
            );
        }

        function open() {
            modalReturnFocusEl = document.activeElement;
            downloadModal.classList.remove('hidden');
            closeModal.focus();
        }

        function close() {
            if (downloadModal.classList.contains('hidden')) return;
            downloadModal.classList.add('hidden');
            if (modalReturnFocusEl && typeof modalReturnFocusEl.focus === 'function') {
                modalReturnFocusEl.focus();
            }
            modalReturnFocusEl = null;
        }

        downloadAppBtn.addEventListener('click', open);
        closeModal.addEventListener('click', close);

        downloadModal.addEventListener('click', (e) => {
            if (e.target === downloadModal) {
                close();
            }
        });

        downloadModal.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                close();
                return;
            }
            if (e.key === 'Tab') {
                const focusables = getModalFocusableElements();
                if (focusables.length === 0) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        });

        return { open, close };
    }

    function renderHostPairingUI(els, pairingInfo, pairingUrl) {
        els.myPeerIdEl.textContent = pairingInfo.pairingCode;
        clearElement(els.qrcodeContainer);
        els.qrcodeContainer.classList.remove('is-loading');
        els.qrcodeContainer.setAttribute('aria-busy', 'false');
        els.pairingLink.href = pairingUrl;
        els.pairingLink.textContent = pairingUrl;
        els.pairingLink.hidden = false;

        if (typeof QRCode !== 'undefined') {
            try {
                new QRCode(els.qrcodeContainer, {
                    text: pairingUrl,
                    width: 192,
                    height: 192,
                    colorDark: '#0f172a',
                    colorLight: '#ffffff',
                    correctLevel: QRCode.CorrectLevel.L
                });
            } catch (_err) {
                els.qrcodeContainer.textContent = 'QR unavailable. Copy the link below.';
            }
        } else {
            els.qrcodeContainer.textContent = 'QR library unavailable. Copy the link below.';
        }
    }

    function clearHostPairingUI(els) {
        els.myPeerIdEl.textContent = 'Generating...';
        clearElement(els.qrcodeContainer);
        els.qrcodeContainer.classList.add('is-loading');
        els.qrcodeContainer.setAttribute('aria-busy', 'true');
        const loadingText = document.createElement('span');
        loadingText.className = 'hint';
        loadingText.textContent = 'Generating QR code...';
        els.qrcodeContainer.appendChild(loadingText);
        els.pairingLink.href = '#';
        els.pairingLink.textContent = 'Open pairing link';
        els.pairingLink.hidden = true;
        els.pairingExpiryEl.textContent = '';
    }

    function renderTrustedDevices(opts) {
        const { list, countEl, listEl, onRevoke } = opts;
        countEl.textContent = String(list.length);
        clearElement(listEl);

        if (list.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state empty-state--compact';
            empty.appendChild(createSvgIcon(SHIELD_CHECK_ICON_PATHS, 'var(--text-muted)', 18));
            const msg = document.createElement('p');
            msg.className = 'hint';
            msg.textContent = 'No remembered trusted devices yet.';
            empty.appendChild(msg);
            listEl.appendChild(empty);
            return;
        }

        list.forEach((dev) => {
            const row = document.createElement('div');
            row.className = 'trusted-device-row';

            const info = document.createElement('div');
            const title = document.createElement('strong');
            title.textContent = dev.label;
            const meta = document.createElement('div');
            meta.className = 'hint';
            meta.textContent = `${dev.fingerprint} • Trusted ${new Date(dev.trustedAt).toLocaleDateString()}`;
            info.appendChild(title);
            info.appendChild(meta);

            const revokeBtn = document.createElement('button');
            revokeBtn.type = 'button';
            revokeBtn.className = 'danger-btn';
            revokeBtn.textContent = 'Revoke';
            revokeBtn.addEventListener('click', () => onRevoke(dev.fingerprint));

            row.appendChild(info);
            row.appendChild(revokeBtn);
            listEl.appendChild(row);
        });
    }

    function renderHistory(opts) {
        const {
            sec,
            historyStack,
            copyLatestBtn,
            totalCount,
            visible,
            searchQuery,
            onClearSearch,
            onTogglePin,
            onCopyItem,
            onDownloadImage,
            onDownloadFile,
            onDeleteItem
        } = opts;

        clearElement(historyStack);
        copyLatestBtn.disabled = totalCount === 0;

        if (visible.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state history-empty';
            empty.appendChild(createSvgIcon(INBOX_ICON_PATHS, 'var(--text-muted)', 24));

            const title = document.createElement('p');
            title.className = 'empty-state-title';
            title.textContent = searchQuery ? 'No history items match your search' : 'No clipboard history yet';

            const desc = document.createElement('p');
            desc.className = 'empty-state-desc';
            desc.textContent = searchQuery
                ? 'Try a different filter or clear the search input.'
                : 'Click Send Clipboard, paste text above, or drop a file here to sync.';

            empty.appendChild(title);
            empty.appendChild(desc);

            if (searchQuery) {
                const resetSearchBtn = document.createElement('button');
                resetSearchBtn.type = 'button';
                resetSearchBtn.className = 'secondary-btn btn-compact';
                resetSearchBtn.textContent = 'Clear Search';
                resetSearchBtn.addEventListener('click', onClearSearch);
                empty.appendChild(resetSearchBtn);
            }

            historyStack.appendChild(empty);
            return;
        }

        visible.forEach((item) => {
            const el = document.createElement('div');
            el.className = `history-item${item.pinned ? ' pinned' : ''}`;

            const contentWrap = document.createElement('div');
            contentWrap.className = 'history-content';

            if (item.type === 'image') {
                sec.validateImageContent(item.mimeType, item.data);
                const imgBox = document.createElement('div');
                imgBox.className = 'history-image';
                const img = document.createElement('img');
                img.src = item.data;
                img.alt = 'Synced clipboard image';
                imgBox.appendChild(img);
                contentWrap.appendChild(imgBox);
            } else if (item.type === 'file') {
                const fileBox = document.createElement('div');
                fileBox.className = 'history-file';
                fileBox.appendChild(createSvgIcon(FILE_ICON_PATHS, 'var(--accent-ink)', 16));
                const fileSpan = document.createElement('span');
                const sizePart = item.totalBytes ? ` (${formatBytes(item.totalBytes)})` : '';
                fileSpan.textContent = `${item.fileName || item.data}${sizePart}`;
                fileBox.appendChild(fileSpan);
                contentWrap.appendChild(fileBox);
            } else {
                const lines = item.data.split('\n');
                const isLong = lines.length > 3 || item.data.length > 200;
                const preview = isLong ? lines.slice(0, 2).join('\n').slice(0, 200) + '...' : item.data;

                const textDiv = document.createElement('div');
                textDiv.className = `history-text ${isLong ? 'truncated' : ''}`;
                textDiv.textContent = preview;
                contentWrap.appendChild(textDiv);

                if (isLong) {
                    const expandBtn = document.createElement('button');
                    expandBtn.type = 'button';
                    expandBtn.className = 'expand-btn';
                    expandBtn.textContent = 'Show more';
                    expandBtn.setAttribute('aria-expanded', 'false');
                    expandBtn.addEventListener('click', () => {
                        const expanded = textDiv.classList.contains('expanded');
                        if (expanded) {
                            textDiv.textContent = preview;
                            textDiv.classList.remove('expanded');
                            textDiv.classList.add('truncated');
                            expandBtn.textContent = 'Show more';
                            expandBtn.setAttribute('aria-expanded', 'false');
                        } else {
                            textDiv.textContent = item.data;
                            textDiv.classList.remove('truncated');
                            textDiv.classList.add('expanded');
                            expandBtn.textContent = 'Show less';
                            expandBtn.setAttribute('aria-expanded', 'true');
                        }
                    });
                    contentWrap.appendChild(expandBtn);
                }
            }

            const timeRow = document.createElement('div');
            timeRow.className = 'history-time';

            const dirSpan = document.createElement('span');
            dirSpan.className = item.direction === 'sent' ? 'dir-sent' : 'dir-received';
            dirSpan.textContent = item.direction === 'sent' ? 'Sent' : 'Received';

            const timeObj = item.timestamp instanceof Date ? item.timestamp : new Date(item.timestamp);
            const timeStr = timeObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const typeBadge = document.createElement('span');
            typeBadge.className = 'type-badge';
            typeBadge.textContent = item.type.charAt(0).toUpperCase() + item.type.slice(1);

            const timeLabel = document.createElement('span');
            timeLabel.textContent = timeStr;

            timeRow.appendChild(dirSpan);
            timeRow.appendChild(timeLabel);
            timeRow.appendChild(typeBadge);
            if (item.pinned) {
                const pinBadge = document.createElement('span');
                pinBadge.className = 'pin-badge';
                pinBadge.textContent = 'Pinned';
                timeRow.appendChild(pinBadge);
            }
            contentWrap.appendChild(timeRow);

            const actionsWrap = document.createElement('div');
            actionsWrap.className = 'history-actions';

            const pinBtn = document.createElement('button');
            pinBtn.type = 'button';
            pinBtn.className = 'icon-btn pin-item-btn';
            pinBtn.title = item.pinned ? 'Unpin item' : 'Pin item';
            pinBtn.setAttribute('aria-label', item.pinned ? 'Unpin item' : 'Pin item');
            pinBtn.setAttribute('aria-pressed', String(Boolean(item.pinned)));
            setButtonIcon(pinBtn, PIN_ICON_PATHS, item.pinned ? 'var(--warning)' : 'currentColor');
            pinBtn.addEventListener('click', () => onTogglePin(item.id));
            actionsWrap.appendChild(pinBtn);

            if (item.type !== 'file') {
                const copyBtn = document.createElement('button');
                copyBtn.type = 'button';
                copyBtn.className = 'icon-btn copy-item-btn';
                copyBtn.title = 'Copy to clipboard';
                copyBtn.setAttribute('aria-label', 'Copy item to clipboard');
                setButtonIcon(copyBtn, COPY_ICON_PATHS);
                copyBtn.addEventListener('click', () => {
                    onCopyItem(item);
                    flashCopyFeedback(copyBtn);
                });
                actionsWrap.appendChild(copyBtn);
            }

            if (item.type === 'image') {
                const dlBtn = document.createElement('button');
                dlBtn.type = 'button';
                dlBtn.className = 'icon-btn download-item-btn';
                dlBtn.title = 'Download image';
                dlBtn.setAttribute('aria-label', 'Download image');
                setButtonIcon(dlBtn, DOWNLOAD_ICON_PATHS);
                dlBtn.addEventListener('click', () => onDownloadImage(item));
                actionsWrap.appendChild(dlBtn);
            } else if (item.type === 'file' && item.objectUrl) {
                const dlFileBtn = document.createElement('button');
                dlFileBtn.type = 'button';
                dlFileBtn.className = 'icon-btn download-item-btn';
                dlFileBtn.title = 'Download file';
                dlFileBtn.setAttribute('aria-label', `Download ${item.fileName || 'file'}`);
                setButtonIcon(dlFileBtn, DOWNLOAD_ICON_PATHS);
                dlFileBtn.addEventListener('click', () => onDownloadFile(item));
                actionsWrap.appendChild(dlFileBtn);
            }

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'icon-btn delete-item-btn';
            delBtn.title = 'Delete item';
            delBtn.setAttribute('aria-label', 'Delete history item');
            setButtonIcon(delBtn, TRASH_ICON_PATHS);
            delBtn.addEventListener('click', () => onDeleteItem(item.id));
            actionsWrap.appendChild(delBtn);

            el.appendChild(contentWrap);
            el.appendChild(actionsWrap);
            historyStack.appendChild(el);
        });
    }

    return {
        CHECK_ICON_PATHS,
        clearElement,
        setInlineError,
        createSvgIcon,
        setButtonIcon,
        flashCopyFeedback,
        formatBytes,
        applyTheme,
        initTheme,
        updateStatus,
        showNotification,
        setupDownloadModal,
        renderHostPairingUI,
        clearHostPairingUI,
        renderTrustedDevices,
        renderHistory
    };
});

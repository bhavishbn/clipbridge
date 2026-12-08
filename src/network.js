(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ClipbridgeNetwork = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const DEFAULT_BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
    const BROKER_STORAGE_KEY = 'clipbridge_broker_url_v1';
    const PUBLISH_TIMEOUT_MS = 10000;

    function getConfiguredBrokerUrl(sec) {
        try {
            const saved = localStorage.getItem(BROKER_STORAGE_KEY);
            if (saved) {
                return sec.validateBrokerUrl(saved);
            }
        } catch (_err) {
            // Fall back to default
        }
        return DEFAULT_BROKER_URL;
    }

    function saveConfiguredBrokerUrl(sec, rawUrl) {
        const validated = sec.validateBrokerUrl(rawUrl);
        try {
            localStorage.setItem(BROKER_STORAGE_KEY, validated);
        } catch (_err) {
            // Storage unavailable
        }
        return validated;
    }

    function clearConfiguredBrokerUrl() {
        try {
            localStorage.removeItem(BROKER_STORAGE_KEY);
        } catch (_err) {}
    }

    function createMqttManager(opts) {
        const {
            mqttLib,
            sec,
            clientId,
            onConnecting,
            onConnect,
            onMessage,
            onError,
            onOffline,
            onReconnect
        } = opts;

        let client = null;
        let connected = false;
        let myLwtRecord = null;
        const activeSubscriptions = new Set();

        function subscribe(topic, force = false) {
            return new Promise((resolve, reject) => {
                if (!client || !connected) {
                    reject(new Error('Not connected to broker'));
                    return;
                }
                if (!force && activeSubscriptions.has(topic)) {
                    resolve();
                    return;
                }
                client.subscribe(topic, { qos: 1 }, (err) => {
                    if (err) {
                        reject(err);
                        return;
                    }
                    activeSubscriptions.add(topic);
                    resolve();
                });
            });
        }

        async function resubscribeAll() {
            for (const topic of Array.from(activeSubscriptions)) {
                await subscribe(topic, true);
            }
        }

        function unsubscribe(topic) {
            if (!topic) return;
            if (client && client.connected && activeSubscriptions.has(topic)) {
                client.unsubscribe(topic);
            }
            activeSubscriptions.delete(topic);
        }

        function publishPacket(packet, timeoutMs = PUBLISH_TIMEOUT_MS) {
            return new Promise((resolve, reject) => {
                if (!packet || !client || !client.connected) {
                    reject(new Error('Not connected to broker'));
                    return;
                }
                let settled = false;
                const timer = setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    reject(new Error('Publish timed out waiting for broker acknowledgment'));
                }, timeoutMs);

                client.publish(packet.topic, packet.envelopeJson, { qos: 1 }, (err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (err) {
                        reject(new Error(`Publish failed: ${err.message || 'broker rejected message'}`));
                        return;
                    }
                    resolve();
                });
            });
        }

        async function connect(brokerUrl) {
            if (client) {
                try { client.end(true); } catch (_e) {}
                client = null;
            }
            connected = false;
            activeSubscriptions.clear();
            if (typeof onConnecting === 'function') {
                onConnecting(brokerUrl);
            }

            myLwtRecord = await sec.createLwtRecord();
            client = mqttLib.connect(brokerUrl, {
                clientId,
                clean: true,
                timerVariant: 'native',
                connectTimeout: 10000,
                reconnectPeriod: 3000,
                keepalive: 60,
                will: {
                    topic: myLwtRecord.lwtTopic,
                    payload: myLwtRecord.willEnvelopeJson,
                    qos: 1,
                    retain: false
                }
            });

            client.on('connect', async () => {
                connected = true;
                if (typeof onConnect === 'function') {
                    await onConnect();
                }
            });

            client.on('message', async (topic, message) => {
                if (typeof onMessage === 'function') {
                    await onMessage(topic, message);
                }
            });

            client.on('error', () => {
                connected = false;
                if (typeof onError === 'function') {
                    onError();
                }
            });

            client.on('offline', () => {
                connected = false;
                if (typeof onOffline === 'function') {
                    onOffline();
                }
            });

            client.on('reconnect', () => {
                if (typeof onReconnect === 'function') {
                    onReconnect();
                }
            });
        }

        function close() {
            if (client) {
                try { client.end(true); } catch (_e) {}
                client = null;
            }
            connected = false;
            activeSubscriptions.clear();
        }

        return {
            isBrokerConnected: () => connected,
            getMyLwtRecord: () => myLwtRecord,
            connect,
            subscribe,
            resubscribeAll,
            unsubscribe,
            publishPacket,
            close
        };
    }

    return {
        DEFAULT_BROKER_URL,
        BROKER_STORAGE_KEY,
        PUBLISH_TIMEOUT_MS,
        getConfiguredBrokerUrl,
        saveConfiguredBrokerUrl,
        clearConfiguredBrokerUrl,
        createMqttManager
    };
});

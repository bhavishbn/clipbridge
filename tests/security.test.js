'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sec = require('../security.js');

async function performHandshake(host, guest, opts = {}) {
    const hello = opts.hello || await guest.startHandshake();
    const challengeRes = await host.handleMessage(hello.topic, hello.envelopeJson);
    assert.equal(challengeRes.event, 'challenge_sent');

    const revealRes = await guest.handleMessage(
        challengeRes.challengePacket.topic,
        challengeRes.challengePacket.envelopeJson
    );
    assert.equal(revealRes.event, 'awaiting_confirm');

    const hostAwait = await host.handleMessage(
        revealRes.revealPacket.topic,
        revealRes.revealPacket.envelopeJson
    );
    assert.equal(hostAwait.event, 'awaiting_confirm');
    assert.equal(hostAwait.sasCode, revealRes.sasCode);

    if (opts.stopBeforeConfirm) {
        return { hostAwait, revealRes };
    }

    const gConf = await guest.confirmSasMatch();
    assert.equal(gConf.event, 'local_confirmed');
    const hConf = await host.confirmSasMatch();
    assert.equal(hConf.event, 'local_confirmed');

    const hFinal = await host.handleMessage(gConf.confirmPacket.topic, gConf.confirmPacket.envelopeJson);
    const gFinal = await guest.handleMessage(hConf.confirmPacket.topic, hConf.confirmPacket.envelopeJson);

    assert.equal(hFinal.event, 'paired');
    assert.equal(gFinal.event, 'paired');
    return { sasCode: hostAwait.sasCode, sessionTopic: hFinal.sessionTopic };
}

test('pairing input rejects short 5-char codes, ?connect= links, and wildcards', () => {
    assert.throws(() => sec.parsePairingInput('ABCDE'), /Invalid pairing code format/);
    assert.throws(() => sec.parsePairingInput('https://example.com/?connect=ABCDE'), /Legacy \?connect=/);
    assert.throws(() => sec.parsePairingInput('+/+'), /Invalid pairing code format/);

    const gen = sec.generatePairingSecret();
    assert.equal(gen.pairingCode.length, 43);
    const fromCode = sec.parsePairingInput(gen.pairingCode);
    assert.equal(fromCode.pairingCode, gen.pairingCode);
    assert.equal(fromCode.secretBytes.length, 32);

    const fromUrl = sec.parsePairingInput(`https://bhavishbn.github.io/clipbridge/#k=${gen.pairingCode}`);
    assert.equal(fromUrl.pairingCode, gen.pairingCode);
});

test('topic derivation hides raw pairing secret and differs from plaintext', async () => {
    const gen = sec.generatePairingSecret();
    const mat = await sec.derivePairingMaterial(gen.secretBytes);
    assert.match(mat.pairingTopic, /^clipbridge\/v1\/p\/[0-9a-f]{32}$/);
    assert.equal(mat.pairingTopic.includes(gen.pairingCode), false);
});

test('mutual commit-then-reveal handshake succeeds, activates only after both confirm, and encrypts clipboard payloads', async () => {
    const host = sec.createHostController({ deviceLabel: 'Laptop' });
    const init = await host.rotatePairing('init');
    const guest = await sec.createGuestController({ pairingInput: init.pairingCode, deviceLabel: 'Phone' });

    const hello = await guest.startHandshake();
    // Wire payload must not contain plaintext device label or secret
    assert.equal(hello.envelopeJson.includes('Phone'), false);
    assert.equal(hello.envelopeJson.includes(init.pairingCode), false);

    const { sasCode } = await performHandshake(host, guest, { hello });
    assert.match(sasCode, /^\d{3}-\d{3}$/);

    // Pairing secret is wiped/rotated once paired
    assert.equal(host.getPairingInfo(), null);

    // Encrypted text transfer
    const sent = await guest.sendSessionMessage({
        v: 1,
        type: 'text',
        payload: 'super-secret-clipboard-value'
    });
    assert.equal(sent.envelopeJson.includes('super-secret-clipboard-value'), false);

    const recv = await host.handleMessage(sent.topic, sent.envelopeJson);
    assert.equal(recv.event, 'session_message');
    assert.equal(recv.message.type, 'text');
    assert.equal(recv.message.payload, 'super-secret-clipboard-value');
});

test('session cannot process clipboard messages before both users confirm SAS', async () => {
    const host = sec.createHostController();
    const init = await host.rotatePairing('init');
    const guest = await sec.createGuestController({ pairingInput: init.pairingCode });
    await performHandshake(host, guest, { stopBeforeConfirm: true });

    await assert.rejects(() => guest.sendSessionMessage({ v: 1, type: 'text', payload: 'early' }), /not paired/);

    // Even if only guest confirms, host must not accept clipboard data yet
    const gConf = await guest.confirmSasMatch();
    await host.handleMessage(gConf.confirmPacket.topic, gConf.confirmPacket.envelopeJson);
    assert.equal(host.getPhase(), 'awaiting_confirm');

    // Forge an encrypted text packet using guest's internal seq before host confirms?
    // Guest itself refuses sendSessionMessage until paired:
    await assert.rejects(() => guest.sendSessionMessage({ v: 1, type: 'text', payload: 'early2' }), /not paired/);
});

test('MITM key substitution produces divergent SAS codes and prevents pairing', async () => {
    const host = sec.createHostController({ deviceLabel: 'Host' });
    const init = await host.rotatePairing('init');
    const guest = await sec.createGuestController({ pairingInput: init.pairingCode, deviceLabel: 'Guest' });

    // Attacker who somehow obtained pairingCode intercepts handshake and swaps hostPubSpki
    const pairingMat = await sec.derivePairingMaterial(sec.parsePairingInput(init.pairingCode).secretBytes);
    const mitmId = sec.generateRandomId(16);
    const mitmKeyPair = await sec.generateEphemeralKeyPair();

    const hello = await guest.startHandshake();
    const challengeRes = await host.handleMessage(hello.topic, hello.envelopeJson);
    assert.equal(challengeRes.event, 'challenge_sent');

    // Decrypt challenge as attacker (simulating leaked pairing secret) and re-encrypt with mitmKeyPair.publicSpki
    const mitmGuard = sec.createReplayGuard({ myId: mitmId, expectedSid: pairingMat.pairingTopicId });
    const decChallenge = await sec.decryptEnvelope({
        key: pairingMat.pairingAesKey,
        topic: pairingMat.pairingTopic,
        envelopeRaw: challengeRes.challengePacket.envelopeJson,
        replayGuard: mitmGuard
    });
    const forgedChallenge = await sec.encryptEnvelope({
        key: pairingMat.pairingAesKey,
        topic: pairingMat.pairingTopic,
        sid: pairingMat.pairingTopicId,
        sender: decChallenge.sender,
        seq: 99,
        innerPayload: {
            v: 1,
            type: 'pair_challenge',
            senderId: decChallenge.sender,
            sessionId: decChallenge.message.sessionId,
            sessionSalt: decChallenge.message.sessionSalt,
            hostPubSpki: mitmKeyPair.publicSpki,
            deviceLabel: 'Host'
        }
    });

    const guestAwait = await guest.handleMessage(pairingMat.pairingTopic, forgedChallenge.envelopeJson);
    const hostAwait = await host.handleMessage(
        guestAwait.revealPacket.topic,
        guestAwait.revealPacket.envelopeJson
    );

    // Because SAS derives from both ephemeral keys + ECDH shared bits, MITM breaks SAS equality!
    assert.notEqual(guestAwait.sasCode, hostAwait.sasCode);

    // Even if users blindly clicked confirm, session keys differ so pair_confirm cannot decrypt!
    const gConf = await guest.confirmSasMatch();
    await assert.rejects(
        () => host.handleMessage(gConf.confirmPacket.topic, gConf.confirmPacket.envelopeJson)
    );
});

test('commit-then-reveal rejects key grinding / key swap after seeing host key', async () => {
    const host = sec.createHostController();
    const init = await host.rotatePairing('init');
    const pairingMat = await sec.derivePairingMaterial(sec.parsePairingInput(init.pairingCode).secretBytes);

    const rogueId = sec.generateRandomId(16);
    const kp1 = await sec.generateEphemeralKeyPair();
    const kp2 = await sec.generateEphemeralKeyPair();
    const commitNonce = sec.base64UrlEncode(globalThis.crypto.getRandomValues(new Uint8Array(32)));
    const commitG = await sec.computeCommitment({
        pairingTopicId: pairingMat.pairingTopicId,
        guestId: rogueId,
        guestPubSpki: kp1.publicSpki,
        commitNonce
    });

    const helloEnv = await sec.encryptEnvelope({
        key: pairingMat.pairingAesKey,
        topic: pairingMat.pairingTopic,
        sid: pairingMat.pairingTopicId,
        sender: rogueId,
        seq: 1,
        innerPayload: { v: 1, type: 'pair_hello', senderId: rogueId, commitG, deviceLabel: 'Rogue' }
    });
    const chal = await host.handleMessage(pairingMat.pairingTopic, helloEnv.envelopeJson);
    assert.equal(chal.event, 'challenge_sent');

    // Now rogue tries to substitute kp2 after seeing hostPubSpki
    const badReveal = await sec.encryptEnvelope({
        key: pairingMat.pairingAesKey,
        topic: pairingMat.pairingTopic,
        sid: pairingMat.pairingTopicId,
        sender: rogueId,
        seq: 2,
        innerPayload: {
            v: 1,
            type: 'pair_reveal',
            senderId: rogueId,
            guestPubSpki: kp2.publicSpki,
            commitNonce
        }
    });
    const res = await host.handleMessage(pairingMat.pairingTopic, badReveal.envelopeJson);
    assert.equal(res.event, 'commit_mismatch');
    assert.equal(res.rotated.pairingCode !== init.pairingCode, true);
    assert.equal(host.getPhase(), 'waiting');
});

test('third device cannot join mid-handshake or after pairing', async () => {
    const host = sec.createHostController();
    const init = await host.rotatePairing('init');
    const guest1 = await sec.createGuestController({ pairingInput: init.pairingCode, deviceLabel: 'Guest1' });
    const guest3 = await sec.createGuestController({ pairingInput: init.pairingCode, deviceLabel: 'Intruder' });

    const hello1 = await guest1.startHandshake();
    const chal1 = await host.handleMessage(hello1.topic, hello1.envelopeJson);
    assert.equal(chal1.event, 'challenge_sent');

    // 3rd device attempts to join while host is mid-handshake with guest1
    const hello3 = await guest3.startHandshake();
    const rejectRes = await host.handleMessage(hello3.topic, hello3.envelopeJson);
    assert.equal(rejectRes.event, 'third_device_rejected');
    assert.ok(rejectRes.rejectPacket);

    const g3Res = await guest3.handleMessage(rejectRes.rejectPacket.topic, rejectRes.rejectPacket.envelopeJson);
    assert.equal(g3Res.event, 'rejected');
    assert.equal(g3Res.reason, 'busy');

    // Original pair still finishes cleanly
    const reveal1 = await guest1.handleMessage(chal1.challengePacket.topic, chal1.challengePacket.envelopeJson);
    await host.handleMessage(reveal1.revealPacket.topic, reveal1.revealPacket.envelopeJson);
    const gConf = await guest1.confirmSasMatch();
    const hConf = await host.confirmSasMatch();
    await host.handleMessage(gConf.confirmPacket.topic, gConf.confirmPacket.envelopeJson);
    await guest1.handleMessage(hConf.confirmPacket.topic, hConf.confirmPacket.envelopeJson);
    assert.equal(host.getPhase(), 'paired');

    // After pairing, old pairing topic is ignored/retired
    const lateGuest = await sec.createGuestController({ pairingInput: init.pairingCode, deviceLabel: 'Late' });
    const lateHello = await lateGuest.startHandshake();
    const lateRes = await host.handleMessage(lateHello.topic, lateHello.envelopeJson);
    assert.equal(lateRes.event, 'unknown_topic');
});

test('pairing secret expires after TTL and rotates on expiry, rejection, and disconnect', async () => {
    let fakeNow = 1000000;
    const host = sec.createHostController({ now: () => fakeNow, ttlMs: 5000 });
    const p1 = await host.rotatePairing('init');

    // Rejection rotates code
    const guest = await sec.createGuestController({ pairingInput: p1.pairingCode });
    const h1 = await guest.startHandshake();
    const c1 = await host.handleMessage(h1.topic, h1.envelopeJson);
    const r1 = await guest.handleMessage(c1.challengePacket.topic, c1.challengePacket.envelopeJson);
    await host.handleMessage(r1.revealPacket.topic, r1.revealPacket.envelopeJson);
    const rej = await host.rejectPairing('rejected');
    assert.equal(rej.event, 'rejected');
    assert.notEqual(rej.rotated.pairingCode, p1.pairingCode);
    assert.notEqual(rej.rotated.pairingTopic, p1.pairingTopic);

    // Expiry rejects guest and rotates code
    const p2 = host.getPairingInfo();
    const guest2 = await sec.createGuestController({ pairingInput: p2.pairingCode });
    const h2 = await guest2.startHandshake();
    fakeNow += 5001;
    assert.equal(host.isPairingExpired(), true);
    const expRes = await host.handleMessage(h2.topic, h2.envelopeJson);
    assert.equal(expRes.event, 'pairing_expired');
    assert.notEqual(expRes.rotated.pairingCode, p2.pairingCode);

    // Disconnect after pairing rotates to a brand-new code
    const p3 = host.getPairingInfo();
    const guest3 = await sec.createGuestController({ pairingInput: p3.pairingCode });
    await performHandshake(host, guest3);
    const disc = await host.disconnect();
    assert.notEqual(disc.rotated.pairingCode, p3.pairingCode);
    assert.equal(host.getPhase(), 'waiting');
});

test('replay, reflection, tampered AAD, and invalid seq poisoning are rejected', async () => {
    const host = sec.createHostController();
    const init = await host.rotatePairing('init');
    const guest = await sec.createGuestController({ pairingInput: init.pairingCode });
    await performHandshake(host, guest);

    const msg1 = await guest.sendSessionMessage({ v: 1, type: 'text', payload: 'hello-1' });
    const parsed1 = JSON.parse(msg1.envelopeJson);

    // Corrupt ciphertext with high seq=9999 must NOT poison replay window
    const forgedHighSeq = JSON.stringify({ ...parsed1, seq: 9999 });
    await assert.rejects(() => host.handleMessage(msg1.topic, forgedHighSeq));

    // Tampered AAD field (sid) must fail authentication
    const tamperedSid = JSON.stringify({ ...parsed1, sid: '0'.repeat(32) });
    await assert.rejects(() => host.handleMessage(msg1.topic, tamperedSid));

    // Legitimate msg1 (seq=2) must still succeed!
    const ok1 = await host.handleMessage(msg1.topic, msg1.envelopeJson);
    assert.equal(ok1.message.payload, 'hello-1');

    // Replaying msg1 must fail
    await assert.rejects(() => host.handleMessage(msg1.topic, msg1.envelopeJson), /replay/);

    // Reflecting host's own message back to host must fail
    const hostMsg = await host.sendSessionMessage({ v: 1, type: 'text', payload: 'from-host' });
    await assert.rejects(() => host.handleMessage(hostMsg.topic, hostMsg.envelopeJson), /replay or sender/);
});

test('strict schema validator blocks XSS types, SVG images, MIME mismatches, oversized images, and prototype pollution', () => {
    assert.throws(() => sec.validateInnerMessage({ v: 1, type: '<img src=x onerror=alert(1)>', payload: 'hi' }), /Disallowed/);
    assert.throws(() => sec.validateInnerMessage({
        v: 1,
        type: 'image',
        mimeType: 'image/svg+xml',
        payload: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'
    }), /Unsupported image MIME/);
    assert.throws(() => sec.validateInnerMessage({
        v: 1,
        type: 'image',
        mimeType: 'image/png',
        payload: 'data:image/jpeg;base64,AAAA'
    }), /not a valid base64 data URL matching/);
    assert.throws(() => sec.validateInnerMessage({
        v: 1,
        type: 'image',
        mimeType: 'image/png',
        payload: 'data:image/png;base64,' + 'A'.repeat(sec.MAX_IMAGE_DATA_URL_LENGTH + 4)
    }), /Image is too large/);
    assert.throws(() => sec.validateInnerMessage(JSON.parse('{"v":1,"type":"text","payload":"ok","__proto__":{"polluted":true}}')), /Forbidden object key/);

    // Valid PNG passes
    const ok = sec.validateInnerMessage({
        v: 1,
        type: 'image',
        mimeType: 'image/png',
        payload: 'data:image/png;base64,iVBORw0KGgo='
    });
    assert.equal(ok.type, 'image');
    assert.equal(ok.mimeType, 'image/png');
});

test('max-allowed encrypted image envelope stays strictly under 500 KB', async () => {
    const host = sec.createHostController();
    const init = await host.rotatePairing('init');
    const guest = await sec.createGuestController({ pairingInput: init.pairingCode });
    await performHandshake(host, guest);

    const prefix = 'data:image/png;base64,';
    const maxB64Len = sec.MAX_IMAGE_DATA_URL_LENGTH - prefix.length;
    const validB64Len = maxB64Len - (maxB64Len % 4);
    const maxDataUrl = prefix + 'A'.repeat(validB64Len);

    const pkt = await guest.sendSessionMessage({
        v: 1,
        type: 'image',
        mimeType: 'image/png',
        payload: maxDataUrl
    });
    assert.ok(pkt.envelopeBytes < 500 * 1000, `Expected < 500000 bytes, got ${pkt.envelopeBytes}`);

    const recv = await host.handleMessage(pkt.topic, pkt.envelopeJson);
    assert.equal(recv.event, 'session_message');
    assert.equal(recv.message.type, 'image');
    assert.equal(recv.message.payload.length, maxDataUrl.length);
});

test('encrypted MQTT Last Will verifies offline signal, hides plaintext, blocks replay, and resets on reconnect', async () => {
    const lwt = await sec.createLwtRecord();
    assert.match(lwt.lwtTopic, /^clipbridge\/v1\/w\/[0-9a-f]{32}$/);
    assert.equal(lwt.willEnvelopeJson.includes('lwt_offline'), false);
    assert.equal(lwt.willEnvelopeJson.includes('disconnect'), false);

    const regMsg = sec.validateInnerMessage({
        v: sec.PROTOCOL_VERSION,
        type: 'lwt_register',
        lwtTopic: lwt.lwtTopic,
        lwtSid: lwt.lwtSid,
        lwtSenderId: lwt.lwtSenderId,
        lwtKeyB64: lwt.lwtKeyB64
    });

    const verifier = await sec.createLwtVerifier(regMsg);
    assert.equal(await verifier.verifyOfflineEnvelope(lwt.willEnvelopeJson), true);

    // Duplicate replay of LWT envelope must fail until partner reconnect resets verifier
    await assert.rejects(() => verifier.verifyOfflineEnvelope(lwt.willEnvelopeJson), /replay/);

    verifier.resetAfterPartnerReconnect();
    assert.equal(await verifier.verifyOfflineEnvelope(lwt.willEnvelopeJson), true);
});

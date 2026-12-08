const test = require('node:test');
const assert = require('node:assert/strict');
const pairing = require('../pairing.js');

test('pairing offers use a high entropy room and expire after ten minutes', () => {
    const offer = pairing.createOffer();
    assert.match(offer.roomId, /^[a-f0-9]{32}$/);
    assert.equal(offer.secret.length, 43);
    assert.ok(offer.expiresAt > Date.now());
    assert.ok(offer.expiresAt <= Date.now() + 10 * 60 * 1000 + 50);
});

test('secret is only carried in the URL fragment and offer round trips', () => {
    const offer = pairing.createOffer();
    const url = pairing.offerUrl('https://clipbridge.example/', offer);
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get('connect'), offer.roomId);
    assert.equal(parsed.searchParams.get('expires'), String(offer.expiresAt));
    assert.equal(parsed.searchParams.has('secret'), false);
    assert.equal(pairing.readOffer(url).secret, offer.secret);
});

test('AES-GCM protects payloads and rejects tampering or the wrong secret', async () => {
    const offer = pairing.createOffer();
    const otherOffer = pairing.createOffer();
    const message = { type: 'transfer-chunk', payload: 'private bytes' };
    const envelope = await pairing.encrypt(offer.secret, message);
    assert.deepEqual(await pairing.decrypt(offer.secret, envelope), message);
    await assert.rejects(pairing.decrypt(otherOffer.secret, envelope));
    const tampered = { ...envelope, ciphertext: `${envelope.ciphertext.slice(0, -1)}A` };
    await assert.rejects(pairing.decrypt(offer.secret, tampered));
    await assert.rejects(pairing.decrypt(offer.secret, message), /Unencrypted packet rejected/);
});

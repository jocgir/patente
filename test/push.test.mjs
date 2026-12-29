// Web Push (server/webpush.ts): the encryption, the VAPID header, the subscriptions taken. Nothing leaves the machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64u, unb64u, encrypt, vapidAuth, readTarget, gone } from '../server/webpush.ts';

const enc = new TextEncoder();
const hkdf = async (salt, ikm, info, n) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info },
      await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
      n * 8,
    ),
  );
const ecdhPrivate = (d, pub) =>
  crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', d, x: b64u(unb64u(pub).slice(1, 33)), y: b64u(unb64u(pub).slice(33, 65)) },
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );

/** What the browser does with a push message (RFC 8291): the payload, from its private key and auth secret. */
async function decrypt(body, uaPrivate, uaPublic, auth) {
  const salt = body.slice(0, 16),
    idlen = body[20],
    asPublic = body.slice(21, 21 + idlen);
  assert.equal(new DataView(body.buffer, body.byteOffset).getUint32(16), 4096);
  const as = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: as }, uaPrivate, 256));
  const ua = unb64u(uaPublic);
  const ikm = await hkdf(unb64u(auth), shared, new Uint8Array([...enc.encode('WebPush: info\0'), ...ua, ...asPublic]), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce },
      await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']),
      body.slice(21 + idlen),
    ),
  );
  assert.equal(plain[plain.length - 1], 2, 'the last record’s delimiter');
  return new TextDecoder().decode(plain.slice(0, -1));
}
/** A browser's subscription with fresh keys. */
async function browser(endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const p256dh = b64u(await crypto.subtle.exportKey('raw', pair.publicKey)),
    auth = b64u(crypto.getRandomValues(new Uint8Array(16)));
  return { target: { endpoint, p256dh, auth }, json: { endpoint, keys: { p256dh, auth } }, privateKey: pair.privateKey };
}
async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return {
    publicKey: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d,
    verify: pair.publicKey,
  };
}

test('encryption gives RFC 8291’s example exactly', async () => {
  // RFC 8291, appendix A.
  const target = {
    endpoint: 'https://push.example.net/x',
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  };
  const asPublic = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const keys = {
    privateKey: await ecdhPrivate('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', asPublic),
    publicKey: await crypto.subtle.importKey('raw', unb64u(asPublic), { name: 'ECDH', namedCurve: 'P-256' }, true, []),
  };
  const body = await encrypt(target, 'When I grow up, I want to be a watermelon', { salt: unb64u('DGv6ra1nlYgDCS1FRnbzlw'), keys });
  assert.equal(
    b64u(body),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

test('a message encrypted for a browser opens with its keys', async () => {
  const b = await browser();
  const text = JSON.stringify({ title: 'La semaine à la maison', body: '2 choses à faire, 1 promesse.', url: '/#h=a&t=b' });
  assert.equal(await decrypt(await encrypt(b.target, text), b.privateKey, b.target.p256dh, b.target.auth), text);
});

test('the VAPID header: a JWT for the push service’s origin, signed with the private key', async () => {
  const v = await vapidKeys();
  const at = Date.UTC(2026, 11, 21, 13);
  const h = await vapidAuth('https://fcm.googleapis.com/fcm/send/abc', { ...v, subject: 'https://patente.example.test' }, at);
  const m = h.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/);
  assert.ok(m, h);
  assert.equal(m[4], v.publicKey);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(unb64u(m[1]))), { typ: 'JWT', alg: 'ES256' });
  assert.deepEqual(JSON.parse(new TextDecoder().decode(unb64u(m[2]))), {
    aud: 'https://fcm.googleapis.com',
    exp: at / 1000 + 12 * 3600,
    sub: 'https://patente.example.test',
  });
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, v.verify, unb64u(m[3]), enc.encode(m[1] + '.' + m[2])));
});

test('only subscriptions to the browsers’ push services are taken', async () => {
  const { json } = await browser();
  assert.deepEqual(readTarget(json), { endpoint: json.endpoint, ...json.keys });
  for (const endpoint of [
    'https://web.push.apple.com/QOx',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
    'https://wns2-par02p.notify.windows.com/w/?token=x',
  ])
    assert.ok(readTarget({ ...json, endpoint }), endpoint);
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/x',
    'https://evil.example/fcm.googleapis.com',
    'https://fcm.googleapis.com.evil.example/x',
    'https://fcm.googleapis.com:8443/x',
    'https://127.0.0.1/x',
    'not a url',
  ])
    assert.equal(readTarget({ ...json, endpoint }), null, endpoint);
  assert.equal(readTarget({ ...json, keys: { ...json.keys, auth: 'short' } }), null);
  assert.equal(readTarget({ ...json, keys: { p256dh: 'A'.repeat(87), auth: json.keys.auth } }), null, 'not an uncompressed point');
  assert.equal(readTarget(null), null);
  assert.ok(gone(404) && gone(410) && !gone(201) && !gone(429));
});

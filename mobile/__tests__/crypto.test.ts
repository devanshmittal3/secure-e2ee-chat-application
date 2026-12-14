import {
  associatedData,
  decryptText,
  deriveSessionKey,
  encryptText,
  generateIdentity,
  openLocal,
  randomKey,
  safetyNumber,
  sealLocal,
  sha256Hex,
  uuid,
  verifyKeyLog,
  b64,
} from '../src/crypto';

describe('end-to-end encryption', () => {
  const alice = generateIdentity();
  const bob = generateIdentity();
  const eve = generateIdentity();
  const aad = associatedData('alice-id', 'bob-id');

  test('both sides derive the same key', () => {
    const k1 = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
    const k2 = deriveSessionKey(bob.secretKey, bob.publicKey, alice.publicKey);
    expect(b64.encode(k1)).toEqual(b64.encode(k2));
  });

  test('round trip, including emoji and Hindi text', () => {
    const k = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
    const text = 'Hello mentor 👋 नमस्ते — ünïcödé';
    const env = encryptText(k, text, aad);
    const kb = deriveSessionKey(bob.secretKey, bob.publicKey, alice.publicKey);
    expect(decryptText(kb, env.nonce, env.ciphertext, aad)).toEqual(text);
  });

  test('tampered ciphertext is rejected', () => {
    const k = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
    const env = encryptText(k, 'secret', aad);
    const bytes = b64.decode(env.ciphertext);
    bytes[0] ^= 1;
    expect(() => decryptText(k, env.nonce, b64.encode(bytes), aad)).toThrow();
  });

  test('a third party cannot decrypt', () => {
    const k = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
    const env = encryptText(k, 'secret', aad);
    const ke = deriveSessionKey(eve.secretKey, eve.publicKey, alice.publicKey);
    expect(() => decryptText(ke, env.nonce, env.ciphertext, aad)).toThrow();
  });

  test('server cannot re-route a message to another recipient', () => {
    const k = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
    const env = encryptText(k, 'secret', aad);
    expect(() => decryptText(k, env.nonce, env.ciphertext, associatedData('alice-id', 'eve-id'))).toThrow();
  });

  test('nonces never repeat', () => {
    const k = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      seen.add(encryptText(k, 'x', aad).nonce);
    }
    expect(seen.size).toBe(1000);
  });

  test('invalid or low-order public keys are refused', () => {
    expect(() => deriveSessionKey(alice.secretKey, alice.publicKey, b64.encode(new Uint8Array(5)))).toThrow();
    expect(() => deriveSessionKey(alice.secretKey, alice.publicKey, b64.encode(new Uint8Array(32)))).toThrow();
  });
});

describe('helpers', () => {
  test('local sealing round trip', () => {
    const key = randomKey();
    expect(openLocal(key, sealLocal(key, '{"a":1}'))).toBe('{"a":1}');
    expect(() => openLocal(randomKey(), sealLocal(key, 'x'))).toThrow();
  });

  test('safety number is the same on both phones', () => {
    const a = generateIdentity();
    const b = generateIdentity();
    expect(safetyNumber(a.publicKey, b.publicKey)).toEqual(safetyNumber(b.publicKey, a.publicKey));
    expect(safetyNumber(a.publicKey, b.publicKey)).toHaveLength(12);
  });

  test('uuid format', () => {
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test('key log chain verification matches the server formula', () => {
    const user = 'u1';
    const k1 = generateIdentity().publicKey;
    const k2 = generateIdentity().publicKey;
    const genesis = '0'.repeat(64);
    const h1 = sha256Hex(`${genesis}|${user}|${k1}|1000`);
    const h2 = sha256Hex(`${h1}|${user}|${k2}|2000`);
    const log = [
      { id: 1, publicKey: k1, prevHash: genesis, entryHash: h1, createdAtMillis: 1000 },
      { id: 2, publicKey: k2, prevHash: h1, entryHash: h2, createdAtMillis: 2000 },
    ];
    expect(verifyKeyLog(user, log, k2)).toBeNull();
    expect(verifyKeyLog(user, log, k1)).not.toBeNull(); // server serving an old key
    expect(verifyKeyLog(user, [log[1]], k2)).not.toBeNull(); // history deleted
    expect(verifyKeyLog(user, [log[0], { ...log[1], publicKey: k1 }], k1)).not.toBeNull(); // altered
  });
});

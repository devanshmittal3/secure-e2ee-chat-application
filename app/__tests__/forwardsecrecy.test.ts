/**
 * Demonstration: Stage 1 has NO forward secrecy.
 *
 * Threat model: an attacker records ciphertexts (e.g. a malicious or breached server, which stores
 * every envelope until it is acknowledged, or anyone sniffing traffic). Later, the attacker obtains
 * Bob's long-term private key (stolen/rooted phone, backup leak, malware).
 *
 * With static-key E2EE the session key never changes, so the later key compromise reveals every
 * message ever sent, including ones captured long before the compromise. Forward secrecy means this
 * must NOT be possible. These tests show the current behaviour and keep a failing-on-purpose target.
 */
import {
  associatedData,
  decryptText,
  deriveSessionKey,
  encryptText,
  generateIdentity,
  b64,
} from '../src/crypto';

const aad = associatedData('alice-id', 'bob-id');

/** What an eavesdropper/server captures: only public data. */
type Captured = { nonce: string; ciphertext: string };

function sendMessages(texts: string[]): { captured: Captured[]; alicePublic: string; bob: ReturnType<typeof generateIdentity> } {
  const alice = generateIdentity();
  const bob = generateIdentity();
  const key = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
  return { captured: texts.map(t => encryptText(key, t, aad)), alicePublic: alice.publicKey, bob };
}

describe('forward secrecy (Stage 1: static keys)', () => {
  const history = ['meet at 5pm', 'my exam answers are in the blue folder', 'password is hunter2'];

  test('control: without any key, captured ciphertext is unreadable', () => {
    const { captured, alicePublic } = sendMessages(history);
    const eve = generateIdentity(); // attacker has no access to Bob's key yet
    const wrongKey = deriveSessionKey(eve.secretKey, eve.publicKey, alicePublic);
    for (const c of captured) {
      expect(() => decryptText(wrongKey, c.nonce, c.ciphertext, aad)).toThrow();
    }
  });

  test('LIMITATION: later theft of Bob\'s private key decrypts ALL previously captured messages', () => {
    const { captured, alicePublic, bob } = sendMessages(history);

    // ...time passes; the attacker only now obtains Bob's secret key. Alice's public key is public
    // (it is on the server), so nothing else is needed.
    const stolenKey = deriveSessionKey(bob.secretKey, bob.publicKey, alicePublic);

    const recovered = captured.map(c => decryptText(stolenKey, c.nonce, c.ciphertext, aad));
    expect(recovered).toEqual(history);
  });

  test('root cause: the session key is the same for every message (nothing is ever deleted or rotated)', () => {
    const alice = generateIdentity();
    const bob = generateIdentity();
    const day1 = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
    const day365 = deriveSessionKey(bob.secretKey, bob.publicKey, alice.publicKey);
    expect(b64.encode(day1)).toEqual(b64.encode(day365));
  });

  test('the leaked key also lets the attacker read future messages (no post-compromise security)', () => {
    const alice = generateIdentity();
    const bob = generateIdentity();
    const stolen = deriveSessionKey(bob.secretKey, bob.publicKey, alice.publicKey);
    const live = deriveSessionKey(alice.secretKey, alice.publicKey, bob.publicKey);
    const future = encryptText(live, 'sent after the compromise', aad);
    expect(decryptText(stolen, future.nonce, future.ciphertext, aad)).toBe('sent after the compromise');
  });

  /**
   * TARGET property for Stage 3 (X3DH + Double Ratchet): after the recipient's long-term key is
   * stolen, messages captured earlier must stay unreadable. `test.failing` passes while this property
   * is false. When you implement the ratchet this test will start FAILING; at that point rewrite it
   * to call the new session API and change `test.failing` to `test`.
   */
  test.failing('TARGET: stolen long-term key must NOT decrypt earlier captured messages', () => {
    const { captured, alicePublic, bob } = sendMessages(history);
    const stolenKey = deriveSessionKey(bob.secretKey, bob.publicKey, alicePublic);
    for (const c of captured) {
      expect(() => decryptText(stolenKey, c.nonce, c.ciphertext, aad)).toThrow();
    }
  });
});

/* eslint-disable no-bitwise */
/**
 * All cryptography of the app lives here. The server never sees anything produced by
 * `encryptMessage` in readable form.
 *
 * Stage 1 design (see the project plan):
 *   - Each user has an X25519 identity key pair. The private key never leaves the phone.
 *   - Two users derive the same 32-byte message key: HKDF-SHA256(X25519(mySecret, theirPublic)).
 *   - Every message is sealed with XChaCha20-Poly1305 and a fresh random 24-byte nonce.
 *   - Sender and recipient ids are bound as "associated data", so the server cannot re-route a message.
 * Limitation: no forward secrecy yet (that is Stage 3, the Double Ratchet).
 */
import { x25519 } from '@noble/curves/ed25519.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { base64 } from '@scure/base';

export type KeyPair = { secretKey: string; publicKey: string }; // base64

const INFO = utf8ToBytes('securechat-v1-message-key');
const decoder = {
  decode(bytes: Uint8Array): string {
    // UTF-8 decode without relying on TextDecoder (not available on every Hermes build).
    let out = '';
    let i = 0;
    while (i < bytes.length) {
      const c = bytes[i++];
      if (c < 0x80) {
        out += String.fromCharCode(c);
      } else if (c < 0xe0) {
        out += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i++] & 0x3f));
      } else if (c < 0xf0) {
        out += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
      } else {
        const cp =
          (((c & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)) -
          0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return out;
  },
};

export const b64 = {
  encode: (bytes: Uint8Array) => base64.encode(bytes),
  decode: (text: string) => base64.decode(text),
};

export function generateIdentity(): KeyPair {
  const secret = x25519.utils.randomSecretKey();
  return { secretKey: b64.encode(secret), publicKey: b64.encode(x25519.getPublicKey(secret)) };
}

export function randomKey(): string {
  return b64.encode(randomBytes(32));
}

export function uuid(): string {
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function concatSorted(a: Uint8Array, b: Uint8Array): Uint8Array {
  const [first, second] = bytesToHex(a) < bytesToHex(b) ? [a, b] : [b, a];
  const out = new Uint8Array(first.length + second.length);
  out.set(first, 0);
  out.set(second, first.length);
  return out;
}

/** Both sides compute the same key: order of the two public keys does not matter. */
export function deriveSessionKey(mySecretB64: string, myPublicB64: string, theirPublicB64: string): Uint8Array {
  const theirPublic = b64.decode(theirPublicB64);
  if (theirPublic.length !== 32) {
    throw new Error('Contact public key is invalid');
  }
  const shared = x25519.getSharedSecret(b64.decode(mySecretB64), theirPublic);
  if (shared.every(v => v === 0)) {
    throw new Error('Unsafe public key'); // low-order point
  }
  const salt = sha256(concatSorted(b64.decode(myPublicB64), theirPublic));
  return hkdf(sha256, shared, salt, INFO, 32);
}

export function associatedData(senderId: string, recipientId: string): Uint8Array {
  return utf8ToBytes(`${senderId}>${recipientId}`);
}

export function encryptText(key: Uint8Array, plaintext: string, aad: Uint8Array) {
  const nonce = randomBytes(24);
  const ciphertext = xchacha20poly1305(key, nonce, aad).encrypt(utf8ToBytes(plaintext));
  return { nonce: b64.encode(nonce), ciphertext: b64.encode(ciphertext) };
}

/** Throws if the ciphertext was modified, the wrong key is used, or the ids do not match. */
export function decryptText(key: Uint8Array, nonceB64: string, ciphertextB64: string, aad: Uint8Array): string {
  const plain = xchacha20poly1305(key, b64.decode(nonceB64), aad).decrypt(b64.decode(ciphertextB64));
  return decoder.decode(plain);
}

/** Local data at rest: same AEAD with a device-only key, no associated data. */
export function sealLocal(keyB64: string, plaintext: string): string {
  const { nonce, ciphertext } = encryptText(b64.decode(keyB64), plaintext, new Uint8Array(0));
  return `${nonce}.${ciphertext}`;
}

export function openLocal(keyB64: string, sealed: string): string {
  const [nonce, ciphertext] = sealed.split('.');
  return decryptText(b64.decode(keyB64), nonce, ciphertext, new Uint8Array(0));
}

/** 60-digit safety number, identical on both phones. Compare it in person or over a call. */
export function safetyNumber(publicA: string, publicB: string): string[] {
  const digest = sha256(concatSorted(b64.decode(publicA), b64.decode(publicB)));
  const groups: string[] = [];
  for (let g = 0; g < 12; g++) {
    // 2 bytes per group from a 32-byte digest = 24 bytes used
    const n = ((digest[g * 2] << 8) | digest[g * 2 + 1]) % 100000;
    groups.push(n.toString().padStart(5, '0'));
  }
  return groups;
}

export function fingerprint(publicKey: string): string {
  const hex = bytesToHex(sha256(b64.decode(publicKey))).slice(0, 32);
  return (hex.match(/.{4}/g) ?? []).join(' ');
}

export function sha256Hex(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

export type KeyLogEntry = {
  id: number;
  publicKey: string;
  prevHash: string;
  entryHash: string;
  createdAtMillis: number;
};

/** Verifies the server's hash-chained key history. Returns null if valid, otherwise the problem. */
export function verifyKeyLog(userId: string, entries: KeyLogEntry[], currentKey: string | null): string | null {
  let prev = '0'.repeat(64);
  for (const e of entries) {
    if (e.prevHash !== prev) {
      return `Entry ${e.id} does not link to the previous entry`;
    }
    const expected = sha256Hex(`${e.prevHash}|${userId}|${e.publicKey}|${e.createdAtMillis}`);
    if (expected !== e.entryHash) {
      return `Entry ${e.id} has been altered`;
    }
    prev = e.entryHash;
  }
  const last = entries[entries.length - 1];
  if (currentKey && (!last || last.publicKey !== currentKey)) {
    return 'The current key is not the latest key in the log';
  }
  return null;
}

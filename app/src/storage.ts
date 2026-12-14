/**
 * Secrets (identity private key, refresh token, local database key) go into the Android Keystore
 * through react-native-keychain. Chat history goes into AsyncStorage, but always sealed with
 * XChaCha20-Poly1305 using the device-only database key, so it is unreadable on disk.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { KeyPair, generateIdentity, openLocal, randomKey, sealLocal } from './crypto';

export type Session = {
  accessToken: string;
  refreshToken: string;
  userId: string;
  username: string;
};

const SESSION_SERVICE = 'securechat.session';

async function getSecret(service: string): Promise<string | null> {
  const r = await Keychain.getGenericPassword({ service });
  return r ? r.password : null;
}

async function setSecret(service: string, value: string): Promise<void> {
  await Keychain.setGenericPassword('securechat', value, { service });
}

export async function loadSession(): Promise<Session | null> {
  const raw = await getSecret(SESSION_SERVICE);
  return raw ? (JSON.parse(raw) as Session) : null;
}

export async function saveSession(s: Session | null): Promise<void> {
  if (s) {
    await setSecret(SESSION_SERVICE, JSON.stringify(s));
  } else {
    await Keychain.resetGenericPassword({ service: SESSION_SERVICE });
  }
}

/** Returns this user's identity key pair, creating it on first use. */
export async function loadOrCreateIdentity(userId: string): Promise<{ keys: KeyPair; created: boolean }> {
  const service = `securechat.identity.${userId}`;
  const raw = await getSecret(service);
  if (raw) {
    return { keys: JSON.parse(raw) as KeyPair, created: false };
  }
  const keys = generateIdentity();
  await setSecret(service, JSON.stringify(keys));
  return { keys, created: true };
}

/** Encrypted key-value store for one user's local data. */
export class LocalDb {
  private constructor(private readonly userId: string, private readonly key: string) {}

  static async open(userId: string): Promise<LocalDb> {
    const service = `securechat.dbkey.${userId}`;
    let key = await getSecret(service);
    if (!key) {
      key = randomKey();
      await setSecret(service, key);
    }
    return new LocalDb(userId, key);
  }

  private k(name: string) {
    return `sc:${this.userId}:${name}`;
  }

  async get<T>(name: string, fallback: T): Promise<T> {
    const sealed = await AsyncStorage.getItem(this.k(name));
    if (!sealed) {
      return fallback;
    }
    try {
      return JSON.parse(openLocal(this.key, sealed)) as T;
    } catch {
      return fallback; // corrupted or from an old key
    }
  }

  async set(name: string, value: unknown): Promise<void> {
    await AsyncStorage.setItem(this.k(name), sealLocal(this.key, JSON.stringify(value)));
  }
}

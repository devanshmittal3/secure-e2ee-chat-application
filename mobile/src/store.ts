/**
 * The chat engine: receives envelopes, decrypts them, stores history locally (encrypted),
 * sends messages and receipts, and tells the screens when something changed.
 */
import { useSyncExternalStore } from 'react';
import { AppState, NativeEventSubscription } from 'react-native';
import { Api, EnvelopeDto, UserDto } from './api';
import {
  KeyPair,
  associatedData,
  decryptText,
  deriveSessionKey,
  encryptText,
  uuid,
} from './crypto';
import { ChatSocket, SocketStatus } from './socket';
import { LocalDb, Session, loadOrCreateIdentity } from './storage';

export type MessageStatus = 'sending' | 'failed' | 'sent' | 'delivered' | 'read';

export type Message = {
  id: string;
  mine: boolean;
  text: string;
  ts: number;
  status?: MessageStatus; // only for my messages
  system?: boolean; // security notices
  readSent?: boolean; // for their messages: read receipt already sent
  nonce?: string; // kept for the Encryption Inspector
  ciphertext?: string;
};

export type Contact = {
  id: string;
  username: string;
  publicKey: string | null;
  verified: boolean;
  keyChanged: boolean;
  unread: number;
  lastTs: number;
  lastText: string;
};

type Payload =
  | { t: 'msg'; id: string; text: string; ts: number }
  | { t: 'rcpt'; ids: string[]; s: 'delivered' | 'read' };

const RANK: Record<MessageStatus, number> = { sending: 0, failed: 0, sent: 1, delivered: 2, read: 3 };
const MAX_HISTORY = 2000;

export class ChatStore {
  me = { id: '', username: '' };
  contacts: Record<string, Contact> = {};
  chats: Record<string, Message[]> = {};
  status: SocketStatus = 'connecting';
  openChatId: string | null = null;
  api!: Api;
  keys!: KeyPair;

  private version = 0;
  private listeners = new Set<() => void>();
  private db!: LocalDb;
  private socket: ChatSocket | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private appState: NativeEventSubscription | null = null;
  private keyUploaded = false;
  private sessionKeys = new Map<string, Uint8Array>();
  private seenEnvelopes = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  private syncing = false;

  // ---------- React binding ----------
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach(l => l());
  }

  // ---------- lifecycle ----------
  async start(session: Session, onLoggedOut: () => void) {
    this.api = new Api(session, onLoggedOut);
    this.me = { id: session.userId, username: session.username };
    this.db = await LocalDb.open(session.userId);
    this.keys = (await loadOrCreateIdentity(session.userId)).keys;
    this.keyUploaded = false;
    this.contacts = await this.db.get<Record<string, Contact>>('contacts', {});
    this.chats = {};
    for (const id of Object.keys(this.contacts)) {
      const msgs = await this.db.get<Message[]>(`chat:${id}`, []);
      // anything still "sending" when the app was closed is retried later
      msgs.forEach(m => {
        if (m.mine && m.status === 'sending') {
          m.status = 'failed';
        }
      });
      this.chats[id] = msgs;
    }
    this.emit();

    this.socket = new ChatSocket(
      () => this.api.validToken(),
      env => this.handleEnvelopes([env]),
      s => {
        this.status = s;
        this.emit();
      },
      () => {
        this.ensureKeyUploaded();
        this.sync();
        this.retryAllFailed();
      },
    );
    this.socket.start();
    this.ensureKeyUploaded();
    // Fallback polling when the socket is down (e.g. the free server is waking up).
    this.pollTimer = setInterval(() => {
      if (this.status !== 'online') {
        this.sync();
      }
    }, 20_000);
    this.appState = AppState.addEventListener('change', state => {
      if (state === 'active') {
        this.socket?.reconnectNow();
        this.sync();
      }
    });
  }

  stop() {
    this.socket?.stop();
    this.socket = null;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
    }
    this.pollTimer = null;
    this.appState?.remove();
    this.appState = null;
    this.contacts = {};
    this.chats = {};
    this.openChatId = null;
    this.sessionKeys.clear();
    this.seenEnvelopes.clear();
    this.emit();
  }

  async logout() {
    const api = this.api;
    this.stop();
    await api?.logout();
  }

  private async ensureKeyUploaded() {
    if (this.keyUploaded) {
      return;
    }
    try {
      await this.api.uploadKey(this.keys.publicKey);
      this.keyUploaded = true;
    } catch {
      // retried on next connect
    }
  }

  // ---------- persistence ----------
  private async persist(contactIds: Iterable<string>) {
    for (const id of contactIds) {
      const msgs = this.chats[id] ?? [];
      if (msgs.length > MAX_HISTORY) {
        this.chats[id] = msgs.slice(msgs.length - MAX_HISTORY);
      }
      await this.db.set(`chat:${id}`, this.chats[id]);
    }
    await this.db.set('contacts', this.contacts);
  }

  // ---------- contacts ----------
  sortedContacts(): Contact[] {
    return Object.values(this.contacts).sort((a, b) => b.lastTs - a.lastTs);
  }

  async addContact(u: UserDto): Promise<Contact> {
    const existing = this.contacts[u.id];
    if (existing) {
      return existing;
    }
    const c: Contact = {
      id: u.id,
      username: u.username,
      publicKey: u.publicKey, // trust on first use; verify with the safety number
      verified: false,
      keyChanged: false,
      unread: 0,
      lastTs: Date.now(),
      lastText: '',
    };
    this.contacts[u.id] = c;
    this.chats[u.id] = this.chats[u.id] ?? [];
    await this.persist([u.id]);
    this.emit();
    return c;
  }

  private async contactFor(userId: string): Promise<Contact | null> {
    if (this.contacts[userId]) {
      return this.contacts[userId];
    }
    try {
      return await this.addContact(await this.api.user(userId));
    } catch {
      return null;
    }
  }

  private markKeyChanged(c: Contact, newKey: string) {
    c.publicKey = newKey;
    c.verified = false;
    c.keyChanged = true;
    this.push(c.id, {
      id: uuid(),
      mine: false,
      system: true,
      text: `${c.username}'s security code changed. This happens when they reinstall the app. Verify the safety number again.`,
      ts: Date.now(),
    });
  }

  /** Checks the server for a newer key; warns if it changed. Called when a chat opens and before sending. */
  async refreshContactKey(contactId: string): Promise<Contact | null> {
    const c = this.contacts[contactId];
    if (!c) {
      return null;
    }
    try {
      const u = await this.api.user(contactId);
      if (u.publicKey && u.publicKey !== c.publicKey) {
        if (c.publicKey) {
          this.markKeyChanged(c, u.publicKey);
        } else {
          c.publicKey = u.publicKey;
        }
        await this.persist([c.id]);
        this.emit();
      }
    } catch {
      // offline: keep the pinned key
    }
    return c;
  }

  async setVerified(contactId: string, verified: boolean) {
    const c = this.contacts[contactId];
    if (c) {
      c.verified = verified;
      c.keyChanged = false;
      await this.persist([c.id]);
      this.emit();
    }
  }

  // ---------- crypto helpers ----------
  private keyFor(c: Contact): Uint8Array {
    if (!c.publicKey) {
      throw new Error(`${c.username} has not opened the app yet, so they have no encryption key.`);
    }
    let k = this.sessionKeys.get(c.publicKey);
    if (!k) {
      k = deriveSessionKey(this.keys.secretKey, this.keys.publicKey, c.publicKey);
      this.sessionKeys.set(c.publicKey, k);
    }
    return k;
  }

  private tryDecrypt(c: Contact, env: EnvelopeDto): Payload | null {
    try {
      const text = decryptText(this.keyFor(c), env.nonce, env.ciphertext, associatedData(env.senderId, env.recipientId));
      const p = JSON.parse(text) as Payload;
      return p && (p.t === 'msg' || p.t === 'rcpt') ? p : null;
    } catch {
      return null;
    }
  }

  private push(contactId: string, m: Message) {
    const list = (this.chats[contactId] = this.chats[contactId] ?? []);
    list.push(m);
    const c = this.contacts[contactId];
    if (c && !m.system) {
      c.lastTs = m.ts;
      c.lastText = m.text;
    }
  }

  // ---------- receiving ----------
  async sync() {
    if (this.syncing || !this.api) {
      return;
    }
    this.syncing = true;
    try {
      const envs = await this.api.pending();
      if (envs.length) {
        await this.handleEnvelopes(envs);
      }
    } catch {
      // offline; try again later
    } finally {
      this.syncing = false;
    }
  }

  /** Envelopes are processed one batch at a time, in order. */
  handleEnvelopes(envs: EnvelopeDto[]): Promise<void> {
    this.queue = this.queue.then(() => this.process(envs)).catch(() => undefined);
    return this.queue;
  }

  private async process(envs: EnvelopeDto[]) {
    const ack: string[] = [];
    const changed = new Set<string>();
    const delivered: Record<string, string[]> = {};

    for (const env of envs) {
      if (env.recipientId !== this.me.id) {
        continue;
      }
      if (this.seenEnvelopes.has(env.id)) {
        ack.push(env.id);
        continue;
      }
      const c = await this.contactFor(env.senderId);
      if (!c) {
        continue; // cannot look up the sender right now; it stays on the server
      }
      let p = this.tryDecrypt(c, env);
      if (!p) {
        await this.refreshContactKey(c.id);
        p = this.tryDecrypt(c, env);
      }
      changed.add(c.id);
      this.seenEnvelopes.add(env.id);
      ack.push(env.id);

      if (!p) {
        this.push(c.id, {
          id: env.id,
          mine: false,
          system: true,
          text: 'A message could not be decrypted (wrong key or modified in transit).',
          ts: env.createdAtMillis,
        });
        continue;
      }
      const list = (this.chats[c.id] = this.chats[c.id] ?? []);
      if (p.t === 'msg') {
        if (list.some(m => m.id === p.id && !m.mine)) {
          continue; // duplicate delivery
        }
        this.push(c.id, {
          id: p.id,
          mine: false,
          text: String(p.text).slice(0, 10_000),
          ts: env.createdAtMillis,
          nonce: env.nonce,
          ciphertext: env.ciphertext,
        });
        if (this.openChatId !== c.id) {
          c.unread += 1;
        }
        (delivered[c.id] = delivered[c.id] ?? []).push(p.id);
      } else {
        const ids = new Set(p.ids);
        for (const m of list) {
          if (m.mine && ids.has(m.id) && RANK[p.s] > RANK[m.status ?? 'sending']) {
            m.status = p.s;
          }
        }
      }
    }

    if (changed.size) {
      await this.persist(changed);
      this.emit();
    }
    if (ack.length) {
      try {
        await this.api.ack(ack);
      } catch {
        // they will be re-delivered and de-duplicated
      }
    }
    for (const [contactId, ids] of Object.entries(delivered)) {
      this.sendReceipt(contactId, ids, 'delivered');
    }
    if (this.openChatId) {
      this.markRead(this.openChatId);
    }
  }

  // ---------- sending ----------
  private async sendPayload(c: Contact, payload: Payload) {
    const env = encryptText(this.keyFor(c), JSON.stringify(payload), associatedData(this.me.id, c.id));
    await this.api.send(c.id, env.nonce, env.ciphertext);
    return env;
  }

  private sendReceipt(contactId: string, ids: string[], s: 'delivered' | 'read') {
    const c = this.contacts[contactId];
    if (c && ids.length) {
      this.sendPayload(c, { t: 'rcpt', ids, s }).catch(() => undefined);
    }
  }

  async sendText(contactId: string, text: string) {
    let c = this.contacts[contactId];
    if (!c) {
      return;
    }
    if (!c.publicKey) {
      c = (await this.refreshContactKey(contactId)) ?? c;
    }
    this.keyFor(c); // throws a readable error if the contact has no key yet
    const m: Message = { id: uuid(), mine: true, text, ts: Date.now(), status: 'sending' };
    this.push(c.id, m);
    await this.persist([c.id]);
    this.emit();
    await this.deliver(c, m);
  }

  private async deliver(c: Contact, m: Message) {
    m.status = 'sending';
    this.emit();
    try {
      const env = await this.sendPayload(c, { t: 'msg', id: m.id, text: m.text, ts: m.ts });
      m.nonce = env.nonce;
      m.ciphertext = env.ciphertext;
      if (RANK[m.status] < RANK.sent) {
        m.status = 'sent';
      }
    } catch {
      m.status = 'failed';
    }
    await this.persist([c.id]);
    this.emit();
  }

  async retry(contactId: string, messageId: string) {
    const c = this.contacts[contactId];
    const m = this.chats[contactId]?.find(x => x.id === messageId);
    if (c && m && m.mine && m.status === 'failed') {
      await this.deliver(c, m);
    }
  }

  private retryAllFailed() {
    for (const [contactId, msgs] of Object.entries(this.chats)) {
      for (const m of msgs) {
        if (m.mine && m.status === 'failed') {
          this.retry(contactId, m.id);
        }
      }
    }
  }

  // ---------- chat screen ----------
  openChat(contactId: string) {
    this.openChatId = contactId;
    const c = this.contacts[contactId];
    if (c) {
      c.unread = 0;
      this.persist([contactId]).catch(() => undefined);
    }
    this.markRead(contactId);
    this.refreshContactKey(contactId);
    this.emit();
  }

  closeChat() {
    this.openChatId = null;
    this.emit();
  }

  private markRead(contactId: string) {
    const ids: string[] = [];
    for (const m of this.chats[contactId] ?? []) {
      if (!m.mine && !m.system && !m.readSent) {
        m.readSent = true;
        ids.push(m.id);
      }
    }
    if (ids.length) {
      this.sendReceipt(contactId, ids, 'read');
      this.persist([contactId]).catch(() => undefined);
    }
  }
}

export const store = new ChatStore();

/** Re-renders the component whenever the store changes. */
export function useStore(): ChatStore {
  useSyncExternalStore(store.subscribe, store.getVersion);
  return store;
}

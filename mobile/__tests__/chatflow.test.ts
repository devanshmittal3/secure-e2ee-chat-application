/**
 * Two app instances (alice and bob) talk through an in-memory fake of the Spring Boot API.
 * Verifies: key upload, encrypted send, decrypt, delivered/read receipts, de-duplication,
 * and that the "server" never sees plaintext.
 */
const mockSecrets = new Map<string, string>();
jest.mock('react-native-keychain', () => ({
  getGenericPassword: async ({ service }: { service: string }) =>
    mockSecrets.has(service) ? { username: 'x', password: mockSecrets.get(service) } : false,
  setGenericPassword: async (_u: string, p: string, { service }: { service: string }) => {
    mockSecrets.set(service, p);
    return { service };
  },
  resetGenericPassword: async ({ service }: { service: string }) => mockSecrets.delete(service),
}));
const mockKv = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockKv.get(k) ?? null,
    setItem: async (k: string, v: string) => void mockKv.set(k, v),
  },
}));

import { ChatStore } from '../src/store';

// ---- fake server, same contract as the Java controllers ----
type Env = { id: string; senderId: string; recipientId: string; nonce: string; ciphertext: string; createdAtMillis: number };
const users: Record<string, { id: string; username: string; publicKey: string | null }> = {
  'id-alice': { id: 'id-alice', username: 'alice', publicKey: null },
  'id-bob': { id: 'id-bob', username: 'bob', publicKey: null },
};
const tokenToUser: Record<string, string> = { 'tok-alice': 'id-alice', 'tok-bob': 'id-bob' };
let envelopes: Env[] = [];
const everythingServerSaw: string[] = [];
let n = 0;

function reply(status: number, body?: unknown) {
  return { ok: status < 400, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) };
}

(globalThis as any).fetch = async (url: string, init: any) => {
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  const me = tokenToUser[(init.headers.Authorization ?? '').replace('Bearer ', '')];
  if (init.body) {
    everythingServerSaw.push(init.body);
  }
  if (!me) {
    return reply(401, { message: 'unauthorised' });
  }
  const body = init.body ? JSON.parse(init.body) : undefined;
  if (path === '/api/v1/users/me') return reply(200, users[me]);
  if (path.startsWith('/api/v1/users/search')) return reply(200, Object.values(users).filter(u => u.id !== me));
  if (path.startsWith('/api/v1/users/')) return reply(200, users[path.split('/').pop()!]);
  if (path === '/api/v1/keys' && init.method === 'PUT') {
    users[me].publicKey = body.publicKey;
    return reply(200, {});
  }
  if (path === '/api/v1/messages' && init.method === 'POST') {
    const e = { id: `env-${++n}`, senderId: me, ...body, createdAtMillis: Date.now() };
    envelopes.push(e);
    return reply(201, { id: e.id, createdAtMillis: e.createdAtMillis });
  }
  if (path === '/api/v1/messages/pending') return reply(200, envelopes.filter(e => e.recipientId === me));
  if (path === '/api/v1/messages/ack') {
    envelopes = envelopes.filter(e => !(e.recipientId === me && body.ids.includes(e.id)));
    return reply(200);
  }
  return reply(404, { message: 'not found' });
};

// WebSocket that never connects: the app must still work through polling / sync().
(globalThis as any).WebSocket = class {
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 0;
  close() {}
  send() {}
};

const session = (name: 'alice' | 'bob') => ({
  accessToken: `tok-${name}`,
  refreshToken: 'r',
  userId: `id-${name}`,
  username: name,
});

const flush = () => new Promise<void>(r => setTimeout(r, 10));

test('alice and bob exchange an encrypted message with receipts', async () => {
  const alice = new ChatStore();
  const bob = new ChatStore();
  await alice.start(session('alice'), () => {});
  await bob.start(session('bob'), () => {});
  await flush();
  expect(users['id-alice'].publicKey).toBeTruthy();
  expect(users['id-bob'].publicKey).toBeTruthy();

  await alice.addContact(users['id-bob']);
  await alice.sendText('id-bob', 'Top secret: viva is on Friday 🤫');
  const sent = alice.chats['id-bob'].find(m => m.mine)!;
  expect(sent.status).toBe('sent');

  // The server never saw the plaintext
  expect(everythingServerSaw.join('\n')).not.toContain('viva is on Friday');

  // Bob syncs, decrypts, and sends a delivered receipt
  await bob.sync();
  await flush();
  const got = bob.chats['id-alice'];
  expect(got).toHaveLength(1);
  expect(got[0].text).toBe('Top secret: viva is on Friday 🤫');
  expect(bob.contacts['id-alice'].unread).toBe(1);

  await alice.sync();
  await flush();
  expect(alice.chats['id-bob'].find(m => m.mine)!.status).toBe('delivered');

  // Bob opens the chat -> read receipt
  bob.openChat('id-alice');
  await flush();
  await alice.sync();
  await flush();
  expect(alice.chats['id-bob'].find(m => m.mine)!.status).toBe('read');
  expect(bob.contacts['id-alice'].unread).toBe(0);

  // Every envelope was acknowledged and deleted from the server
  expect(envelopes).toHaveLength(0);

  // Bob replies
  await bob.sendText('id-alice', 'Got it, thanks!');
  await alice.sync();
  await flush();
  expect(alice.chats['id-bob'].map(m => m.text)).toEqual(['Top secret: viva is on Friday 🤫', 'Got it, thanks!']);

  alice.stop();
  bob.stop();
});

test('history is stored encrypted on the device', () => {
  const allStored = [...mockKv.values()].join('\n');
  expect(allStored).not.toContain('viva is on Friday');
  expect(allStored).not.toContain('Got it, thanks');
});

test('a key change is detected and flagged', async () => {
  const alice = new ChatStore();
  await alice.start(session('alice'), () => {});
  await alice.sync();
  expect(alice.contacts['id-bob'].keyChanged).toBe(false);
  // bob "reinstalls" -> new key on the server
  mockSecrets.delete('securechat.identity.id-bob');
  const bob = new ChatStore();
  await bob.start(session('bob'), () => {});
  await flush();
  await bob.sendText('id-alice', 'new phone who dis');
  await alice.sync();
  await flush();
  expect(alice.contacts['id-bob'].keyChanged).toBe(true);
  expect(alice.chats['id-bob'].some(m => m.system)).toBe(true);
  expect(alice.chats['id-bob'].some(m => m.text === 'new phone who dis')).toBe(true);
  alice.stop();
  bob.stop();
});

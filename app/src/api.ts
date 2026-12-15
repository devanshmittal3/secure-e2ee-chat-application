import { API_URL, REQUEST_TIMEOUT_MS } from './config';
import { KeyLogEntry } from './crypto';
import { Session, saveSession } from './storage';

export type UserDto = { id: string; username: string; publicKey: string | null };
export type EnvelopeDto = {
  id: string;
  senderId: string;
  recipientId: string;
  nonce: string;
  ciphertext: string;
  createdAtMillis: number;
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type TokensResponse = {
  accessToken: string;
  refreshToken: string;
  userId: string;
  username: string;
};

async function rawRequest(method: string, path: string, body?: unknown, token?: string): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e: any) {
    console.warn('[api] fetch failed', method, API_URL + path, e);
    const reason = e?.name === 'AbortError' ? 'timed out' : String(e?.message ?? e);
    throw new ApiError(`Cannot reach the server (${reason}).`, 0);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    throw new ApiError(data?.message ?? `Request failed (${res.status})`, res.status);
  }
  return data;
}

function toSession(t: TokensResponse): Session {
  return { accessToken: t.accessToken, refreshToken: t.refreshToken, userId: t.userId, username: t.username };
}

export async function register(username: string, password: string): Promise<Session> {
  return toSession(await rawRequest('POST', '/api/v1/auth/register', { username, password }));
}

export async function login(username: string, password: string): Promise<Session> {
  return toSession(await rawRequest('POST', '/api/v1/auth/login', { username, password }));
}

/** Authenticated client. Refreshes the 15-minute access token automatically. */
export class Api {
  private refreshing: Promise<void> | null = null;

  constructor(public session: Session, private readonly onLoggedOut: () => void) {}

  private async refresh(): Promise<void> {
    if (!this.refreshing) {
      this.refreshing = (async () => {
        try {
          const t: TokensResponse = await rawRequest('POST', '/api/v1/auth/refresh', {
            refreshToken: this.session.refreshToken,
          });
          this.session = toSession(t);
          await saveSession(this.session);
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            await saveSession(null);
            this.onLoggedOut();
          }
          throw e;
        } finally {
          this.refreshing = null;
        }
      })();
    }
    return this.refreshing;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    try {
      return await rawRequest(method, path, body, this.session.accessToken);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await this.refresh();
        return rawRequest(method, path, body, this.session.accessToken);
      }
      throw e;
    }
  }

  /** Makes sure the access token is fresh (used before opening the WebSocket). */
  async validToken(): Promise<string> {
    await this.request('GET', '/api/v1/users/me');
    return this.session.accessToken;
  }

  me = () => this.request<UserDto>('GET', '/api/v1/users/me');
  user = (id: string) => this.request<UserDto>('GET', `/api/v1/users/${id}`);
  search = (q: string) => this.request<UserDto[]>('GET', `/api/v1/users/search?q=${encodeURIComponent(q)}`);
  uploadKey = (publicKey: string) => this.request('PUT', '/api/v1/keys', { publicKey });
  keyLog = (userId: string) => this.request<KeyLogEntry[]>('GET', `/api/v1/keys/log/${userId}`);
  send = (recipientId: string, nonce: string, ciphertext: string) =>
    this.request<{ id: string; createdAtMillis: number }>('POST', '/api/v1/messages', {
      recipientId,
      nonce,
      ciphertext,
    });
  pending = () => this.request<EnvelopeDto[]>('GET', '/api/v1/messages/pending');
  ack = (ids: string[]) => this.request('POST', '/api/v1/messages/ack', { ids });

  async logout(): Promise<void> {
    try {
      await rawRequest('POST', '/api/v1/auth/logout', { refreshToken: this.session.refreshToken });
    } catch {
      // ignore: we log out locally anyway
    }
    await saveSession(null);
  }
}

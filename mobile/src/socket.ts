import { WS_URL } from './config';
import { EnvelopeDto } from './api';

export type SocketStatus = 'connecting' | 'online' | 'offline';

/**
 * Keeps one WebSocket open while the app is running, with automatic reconnect.
 * It only RECEIVES; sending goes over HTTPS so nothing is lost when the socket drops.
 */
export class ChatSocket {
  private ws: WebSocket | null = null;
  private stopped = false;
  private retryMs = 1000;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly getToken: () => Promise<string>,
    private readonly onEnvelope: (e: EnvelopeDto) => void,
    private readonly onStatus: (s: SocketStatus) => void,
    private readonly onConnected: () => void,
  ) {}

  start() {
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    this.clearTimers();
    this.ws?.close();
    this.ws = null;
  }

  /** Call when the app returns to the foreground. */
  reconnectNow() {
    if (this.stopped) {
      return;
    }
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      this.retryMs = 1000;
      this.connect();
    }
  }

  private clearTimers() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
    }
    this.pingTimer = null;
    this.retryTimer = null;
  }

  private async connect() {
    this.clearTimers();
    this.onStatus('connecting');
    let token: string;
    try {
      token = await this.getToken();
    } catch {
      this.scheduleRetry();
      return;
    }
    if (this.stopped) {
      return;
    }
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retryMs = 1000;
      this.onStatus('online');
      this.onConnected();
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send('ping');
        }
      }, 25_000);
    };
    ws.onmessage = ev => {
      if (typeof ev.data !== 'string' || ev.data === 'pong') {
        return;
      }
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'envelope' && msg.envelope) {
          this.onEnvelope(msg.envelope as EnvelopeDto);
        }
      } catch {
        // ignore malformed frames
      }
    };
    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
        this.onStatus('offline');
        this.scheduleRetry();
      }
    };
    ws.onerror = () => {
      // onclose follows and schedules the retry
    };
  }

  private scheduleRetry() {
    if (this.stopped) {
      return;
    }
    this.clearTimers();
    this.onStatus('offline');
    this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, 30_000);
  }
}

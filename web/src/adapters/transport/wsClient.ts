import type { WsClientCommand, WsServerEvent } from './protocol';

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
}

export type WebSocketFactory = (url: string) => WebSocketLike;
export type WsEventListener = (event: WsServerEvent) => void;

const WS_OPEN = 1;

export function resolveWsUrl(path = '/ws'): string {
  if (typeof window === 'undefined') {
    return `ws://127.0.0.1:8765${path}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${protocol}//${window.location.host}${normalized}`;
}

/**
 * Lazy-connecting WebSocket transport supporting injectable sockets for offline tests.
 */
export class WorkbenchWsClient {
  private readonly url: string;
  private readonly createSocket: WebSocketFactory;
  private readonly listeners = new Set<WsEventListener>();
  private socket: WebSocketLike | null = null;
  private connectPromise: Promise<WebSocketLike> | null = null;

  constructor(
    url = resolveWsUrl('/ws'),
    createSocket: WebSocketFactory = (targetUrl) => new WebSocket(targetUrl),
  ) {
    this.url = url;
    this.createSocket = createSocket;
  }

  isConnected(): boolean {
    return this.socket !== null && this.socket.readyState === WS_OPEN;
  }

  subscribe(listener: WsEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async send(command: WsClientCommand): Promise<void> {
    const activeSocket = await this.ensureConnected();
    activeSocket.send(JSON.stringify(command));
  }

  close(): void {
    this.connectPromise = null;
    if (this.socket) {
      const current = this.socket;
      this.socket = null;
      current.onopen = null;
      current.onmessage = null;
      current.onerror = null;
      current.onclose = null;
      current.close();
    }
  }

  private ensureConnected(): Promise<WebSocketLike> {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      return Promise.resolve(this.socket);
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = new Promise<WebSocketLike>((resolve, reject) => {
      let settled = false;
      let ws: WebSocketLike;
      try {
        ws = this.createSocket(this.url);
      } catch {
        this.connectPromise = null;
        reject(new Error('Backend WebSocket is unavailable.'));
        return;
      }

      this.socket = ws;

      const failHandshake = () => {
        if (this.socket === ws) {
          this.socket = null;
        }
        this.connectPromise = null;
        if (!settled) {
          settled = true;
          reject(new Error('Backend WebSocket is unavailable.'));
        }
      };

      ws.onopen = () => {
        this.connectPromise = null;
        if (!settled) {
          settled = true;
          resolve(ws);
        }
      };

      ws.onmessage = (msgEvent) => {
        this.handleMessage(msgEvent.data);
      };

      ws.onerror = () => {
        failHandshake();
      };

      ws.onclose = () => {
        failHandshake();
      };

      if (ws.readyState === WS_OPEN) {
        this.connectPromise = null;
        settled = true;
        resolve(ws);
      }
    });

    return this.connectPromise;
  }

  private handleMessage(rawData: unknown): void {
    if (typeof rawData !== 'string') return;
    try {
      const parsed = JSON.parse(rawData) as WsServerEvent;
      if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) return;
      for (const listener of this.listeners) {
        listener(parsed);
      }
    } catch {
      // Ignore malformed frames from transport.
    }
  }
}

import type { WsClientCommand, WsServerEvent } from '@signature-harness/contracts';
import { AppError } from '../../core/errors.js';
import type {
  WsCommandHandler,
  WsCommandRegistrar,
  WsConnection,
} from '../../core/extensions/contracts.js';

export interface WsSocketLike {
  readonly OPEN: number;
  readonly readyState: number;
  send(data: string): void;
  on(event: 'message', listener: (raw: Buffer | string) => void): void;
  on(event: 'close', listener: () => void): void;
}

export class WsHub implements WsCommandRegistrar {
  private readonly handlers = new Map<WsClientCommand['type'], WsCommandHandler>();
  private readonly clients = new Set<WsSocketLike>();

  register<T extends WsClientCommand['type']>(
    type: T,
    handler: (
      command: Extract<WsClientCommand, { type: T }>,
      conn: WsConnection,
    ) => Promise<void> | void,
  ): void {
    this.handlers.set(type, handler as WsCommandHandler);
  }

  broadcast(event: WsServerEvent): void {
    const serialized = JSON.stringify(event);
    for (const socket of this.clients) {
      if (socket.readyState === socket.OPEN) {
        socket.send(serialized);
      }
    }
  }

  hasClients(): boolean {
    return this.clients.size > 0;
  }

  attachClient(socket: WsSocketLike): void {
    this.clients.add(socket);
    const closeListeners = new Set<() => void>();
    const conn: WsConnection = {
      send: (event: WsServerEvent) => {
        if (socket.readyState === socket.OPEN) {
          socket.send(JSON.stringify(event));
        }
      },
      onClose: (listener: () => void) => {
        closeListeners.add(listener);
      },
    };

    socket.on('message', (raw: Buffer | string) => {
      void this.handleRawMessage(raw.toString(), conn);
    });

    socket.on('close', () => {
      this.clients.delete(socket);
      for (const listener of closeListeners) {
        listener();
      }
      closeListeners.clear();
    });
  }

  private async handleRawMessage(raw: string, conn: WsConnection): Promise<void> {
    let parsed: WsClientCommand;
    try {
      parsed = JSON.parse(raw) as WsClientCommand;
      if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
        conn.send({ type: 'error', code: 'INVALID_WS_FRAME', message: 'Invalid WebSocket command.' });
        return;
      }
    } catch {
      conn.send({ type: 'error', code: 'INVALID_JSON', message: 'Malformed JSON WebSocket frame.' });
      return;
    }

    const handler = this.handlers.get(parsed.type);
    if (!handler) {
      conn.send({
        type: 'error',
        code: 'UNKNOWN_COMMAND',
        message: `Unsupported WebSocket command: ${parsed.type}`,
      });
      return;
    }

    try {
      await handler(parsed, conn);
    } catch (err) {
      if (err instanceof AppError) {
        conn.send({ type: 'error', code: err.code, message: err.message });
      } else {
        conn.send({
          type: 'error',
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : 'Internal WebSocket command failure.',
        });
      }
    }
  }
}

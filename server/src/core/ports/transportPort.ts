import type { WsClientCommand, WsServerEvent } from '@signature-harness/contracts';

export interface HttpRequestLike {
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
}

export interface HttpReplyLike {
  code(statusCode: number): HttpReplyLike;
  send(payload?: unknown): unknown;
}

export type HttpRouteHandler = (req: HttpRequestLike, reply: HttpReplyLike) => Promise<unknown> | unknown;

export interface RouteRegistrar {
  get(path: string, handler: HttpRouteHandler): void;
  post(path: string, handler: HttpRouteHandler): void;
  patch(path: string, handler: HttpRouteHandler): void;
  delete(path: string, handler: HttpRouteHandler): void;
}

export interface WsConnection {
  send(event: WsServerEvent): void;
  onClose(listener: () => void): void;
}

export type WsCommandHandler = (command: WsClientCommand, conn: WsConnection) => Promise<void> | void;

export interface WsCommandRegistrar {
  register<T extends WsClientCommand['type']>(
    type: T,
    handler: (command: Extract<WsClientCommand, { type: T }>, conn: WsConnection) => Promise<void> | void,
  ): void;
  broadcast(event: WsServerEvent): void;
  hasClients(): boolean;
}

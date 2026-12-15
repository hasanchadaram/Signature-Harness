import fs from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { AppError } from '../../core/errors.js';
import type {
  ServerConfig,
  ServerExtensionContext,
} from '../../core/extensions/contracts.js';
import type { ServerExtensionRegistry } from '../../core/extensions/registry.js';
import type {
  HttpReplyLike,
  HttpRequestLike,
  HttpRouteHandler,
  RouteRegistrar,
} from '../../core/ports/transportPort.js';
import type { WsHub } from './wsHub.js';

function adaptRequest(req: FastifyRequest): HttpRequestLike {
  return {
    params: (req.params as Record<string, string>) ?? {},
    query: (req.query as Record<string, string | undefined>) ?? {},
    body: req.body,
    headers: req.headers as Record<string, string | string[] | undefined>,
  };
}

function adaptReply(reply: FastifyReply): HttpReplyLike {
  const wrapper: HttpReplyLike = {
    code(statusCode: number) {
      reply.code(statusCode);
      return wrapper;
    },
    send(payload?: unknown) {
      return reply.send(payload);
    },
  };
  return wrapper;
}

function isAllowedHost(hostHeader: string | undefined, allowedHosts: readonly string[]): boolean {
  if (!hostHeader) return false;
  const hostname = hostHeader.split(':')[0].trim().toLowerCase();
  return allowedHosts.includes(hostname);
}

export async function createHttpServer(options: {
  config: ServerConfig;
  registry: ServerExtensionRegistry;
  extContext: ServerExtensionContext;
  wsHub: WsHub;
}): Promise<FastifyInstance> {
  const { config, registry, extContext, wsHub } = options;
  const app = Fastify({ logger: false });

  app.addHook('onRequest', async (req, reply) => {
    const allowed = config.allowedHosts.map((h) => h.toLowerCase());
    if (!isAllowedHost(req.headers.host, allowed)) {
      return reply.code(400).send({ detail: 'Invalid Host header.', code: 'INVALID_HOST' });
    }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({ detail: err.message, code: err.code });
    }
    if (err instanceof ZodError) {
      const msg = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
      return reply.code(422).send({ detail: msg, code: 'VALIDATION_ERROR' });
    }
    const message = err instanceof Error ? err.message : 'Internal server error.';
    return reply.code(500).send({ detail: message, code: 'INTERNAL_ERROR' });
  });

  await app.register(fastifyWebsocket);

  app.get('/api/v1/health', async () => ({
    ok: true,
    version: '0.1.0',
  }));

  app.get('/ws', { websocket: true }, (socket) => {
    wsHub.attachClient(socket);
  });

  const registrar: RouteRegistrar = {
    get(routePath: string, handler: HttpRouteHandler) {
      app.get(routePath, (req, reply) => handler(adaptRequest(req), adaptReply(reply)));
    },
    post(routePath: string, handler: HttpRouteHandler) {
      app.post(routePath, (req, reply) => handler(adaptRequest(req), adaptReply(reply)));
    },
    patch(routePath: string, handler: HttpRouteHandler) {
      app.patch(routePath, (req, reply) => handler(adaptRequest(req), adaptReply(reply)));
    },
    delete(routePath: string, handler: HttpRouteHandler) {
      app.delete(routePath, (req, reply) => handler(adaptRequest(req), adaptReply(reply)));
    },
  };

  for (const mod of registry.getAll()) {
    mod.registerRoutes(registrar, extContext);
    mod.registerWsHandlers?.(wsHub, extContext);
  }

  if (fs.existsSync(path.join(config.webDistDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      wildcard: false,
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/ws')) {
        return reply.code(404).send({ detail: 'Route not found.', code: 'NOT_FOUND' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}

import type { ChatStreamEvent } from '@signature-harness/contracts';
import { z } from 'zod';
import { AppError } from '../../core/errors.js';
import type {
  RouteRegistrar,
  WsCommandRegistrar,
} from '../../core/extensions/contracts.js';
import type { ChatService } from './chatService.js';

const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

const createChatSchema = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    workspacePath: z.string().trim().min(1).max(512).optional(),
    thinkingLevel: z.enum(THINKING_LEVELS).optional(),
  })
  .optional();

const updateChatSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  workspacePath: z.string().trim().min(1).max(512).optional(),
  thinkingLevel: z.enum(THINKING_LEVELS).optional(),
});

export function registerChatRoutes(routes: RouteRegistrar, service: ChatService): void {
  routes.get('/api/v1/engine/status', () => service.getEngineStatus());
  routes.get('/api/v1/pi/status', () => service.getEngineStatus());

  routes.get('/api/v1/chats', () => service.listChats());

  routes.post('/api/v1/chats', async (req, reply) => {
    const body = createChatSchema.parse(req.body ?? undefined);
    const created = await service.createChat(body);
    return reply.code(201).send(created);
  });

  routes.get('/api/v1/chats/:id', (req) => service.getChat(req.params.id));

  routes.patch('/api/v1/chats/:id', async (req) => {
    const body = updateChatSchema.parse(req.body);
    return service.updateChat(req.params.id, body);
  });

  routes.delete('/api/v1/chats/:id', async (req, reply) => {
    await service.deleteChat(req.params.id);
    return reply.code(204).send();
  });

  routes.get('/api/v1/chats/:id/commands', (req) => service.listSlashCommands(req.params.id));

  routes.get('/api/v1/chats/:id/context-usage', (req) => ({
    usage: service.getContextUsage(req.params.id),
  }));
}

export function registerChatWsHandlers(ws: WsCommandRegistrar, service: ChatService): void {
  const emit = (event: ChatStreamEvent) => {
    ws.broadcast({ type: 'chat.event', event });
  };

  ws.register('chat.prompt', (cmd, conn) => {
    // Launch asynchronously so WS command loop keeps processing steer / cancel / ui_response.
    void service.sendPrompt(cmd.chatId, cmd.content, emit).catch((err) => {
      if (err instanceof AppError) {
        conn.send({ type: 'error', code: err.code, message: err.message });
      } else {
        conn.send({
          type: 'error',
          code: 'CHAT_PROMPT_FAILED',
          message: err instanceof Error ? err.message : 'Failed to start engine turn.',
        });
      }
    });
  });

  ws.register('chat.steer', async (cmd) => {
    await service.steer(cmd.chatId, cmd.content);
  });

  ws.register('chat.follow_up', async (cmd) => {
    await service.followUp(cmd.chatId, cmd.content);
  });

  ws.register('chat.clear_queue', async (cmd) => {
    const queue = await service.clearQueue(cmd.chatId);
    ws.broadcast({
      type: 'chat.event',
      event: { type: 'queue_updated', chatId: cmd.chatId, queue },
    });
  });

  ws.register('chat.cancel', async (cmd) => {
    await service.cancel(cmd.chatId);
  });

  ws.register('chat.ui_response', (cmd) => {
    service.respondToUiPrompt(cmd.chatId, cmd.response, emit);
  });
}

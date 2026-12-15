import { describe, expect, it, vi } from 'vitest';
import { ApiChatAdapter } from '@/adapters/api/apiChatAdapter';
import { HttpClient } from '@/adapters/transport/httpClient';
import { WorkbenchWsClient } from '@/adapters/transport/wsClient';
import type { ChatStreamEvent } from '@/core/domain/chat';
import { FakeWebSocket } from '../fakes/fakeWebSocket';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ApiChatAdapter', () => {
  it('calls REST endpoints for chat list, get, create, rename/update, commands, and delete', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/v1/chats' && method === 'GET') {
        return jsonResponse([]);
      }
      if (url === '/api/v1/chats' && method === 'POST') {
        return jsonResponse({
          id: 'c-1',
          title: 'Pi Coding',
          workspacePath: 'C:/AI/Signature-Harness-1.0.0',
          thinkingLevel: 'low',
          createdAt: '',
          updatedAt: '',
          messages: [],
        }, 201);
      }
      if (url === '/api/v1/chats/c-1' && method === 'GET') {
        return jsonResponse({
          id: 'c-1',
          title: 'Pi Coding',
          workspacePath: 'C:/AI/Signature-Harness-1.0.0',
          thinkingLevel: 'low',
          createdAt: '',
          updatedAt: '',
          messages: [],
        });
      }
      if (url === '/api/v1/chats/c-1' && method === 'PATCH') {
        return jsonResponse({
          id: 'c-1',
          title: 'Renamed',
          workspacePath: 'C:/AI/Signature-Harness-1.0.0',
          thinkingLevel: 'high',
          createdAt: '',
          updatedAt: '',
          messages: [],
        });
      }
      if (url === '/api/v1/chats/c-1/commands' && method === 'GET') {
        return jsonResponse([{ name: 'review', description: 'Review diff', source: 'prompt' }]);
      }
      if (url === '/api/v1/chats/c-1/context-usage' && method === 'GET') {
        return jsonResponse({ usage: { tokens: 12000, contextWindow: 65536, percent: 18.3 } });
      }
      if (url === '/api/v1/chats/c-1' && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ detail: 'Not Found' }, 404);
    });

    const http = new HttpClient('/api/v1', fetchMock);
    const ws = new WorkbenchWsClient('ws://localhost/ws', () => new FakeWebSocket());
    const adapter = new ApiChatAdapter(http, ws);

    expect(await adapter.listChats()).toEqual([]);
    const created = await adapter.createChat('Pi Coding');
    expect(created.id).toBe('c-1');
    expect((await adapter.getChat('c-1')).title).toBe('Pi Coding');
    expect((await adapter.renameChat('c-1', 'Renamed')).title).toBe('Renamed');
    expect(await adapter.listCommands('c-1')).toHaveLength(1);
    expect(await adapter.getContextUsage('c-1')).toEqual({
      tokens: 12000,
      contextWindow: 65536,
      percent: 18.3,
    });
    await adapter.deleteChat('c-1');

    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('streams prompt events over WebSocket, sends steer/follow-up/ui_response, and sends chat.cancel on abort', async () => {
    const socket = new FakeWebSocket();
    const http = new HttpClient('/api/v1', async () => jsonResponse([]));
    const ws = new WorkbenchWsClient('ws://localhost/ws', () => socket);
    const adapter = new ApiChatAdapter(http, ws);

    const events: ChatStreamEvent[] = [];
    const controller = new AbortController();

    const streamPromise = adapter.sendMessage('chat-1', 'Fix server bug', {
      signal: controller.signal,
      onEvent: (ev) => events.push(ev),
    });

    socket.emitOpen();
    await Promise.resolve();
    expect(JSON.parse(socket.sentMessages[0])).toEqual({
      type: 'chat.prompt',
      chatId: 'chat-1',
      content: 'Fix server bug',
    });

    await adapter.steer('chat-1', 'Check tests first');
    await adapter.followUp('chat-1', 'Commit afterwards');
    await adapter.respondToUiPrompt('chat-1', { promptId: 'p-1', confirmed: true });

    socket.emitMessage({
      type: 'chat.event',
      event: { type: 'run_started', chatId: 'chat-1', messageId: 'm-1', createdAt: '2026-12-13T00:00:00Z' },
    });
    socket.emitMessage({
      type: 'chat.event',
      event: { type: 'token_delta', chatId: 'chat-1', messageId: 'm-1', delta: 'Done' },
    });
    socket.emitMessage({
      type: 'chat.event',
      event: { type: 'run_completed', chatId: 'chat-1', messageId: 'm-1' },
    });

    await streamPromise;
    expect(events.map((e) => e.type)).toEqual(['run_started', 'token_delta', 'run_completed']);
    expect(socket.sentMessages.some((m) => m.includes('"type":"chat.steer"'))).toBe(true);
    expect(socket.sentMessages.some((m) => m.includes('"type":"chat.follow_up"'))).toBe(true);
    expect(socket.sentMessages.some((m) => m.includes('"type":"chat.ui_response"'))).toBe(true);

    const abortController = new AbortController();
    const cancelPromise = adapter.sendMessage('chat-2', 'Edit file', {
      signal: abortController.signal,
      onEvent: () => {},
    });
    abortController.abort();
    await cancelPromise;

    expect(socket.sentMessages.some((raw) => raw.includes('"type":"chat.cancel"'))).toBe(true);
  });
});

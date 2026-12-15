import type {
  ChatConfigUpdate,
  ChatSummary,
  ChatThread,
  ContextUsage,
  PiUiPromptResponse,
} from '@/core/domain/chat';
import type { PiRuntimeInfo, PiSlashCommand } from '@/core/domain/pi';
import type {
  ChatReaderPort,
  ChatStreamHandlers,
  ChatStreamPort,
  ChatWriterPort,
} from '@/core/ports/chatPort';
import type { HttpClient } from '@/adapters/transport/httpClient';
import type { WorkbenchWsClient } from '@/adapters/transport/wsClient';

/**
 * Fastify REST + WebSocket adapter implementing segregated chat read, write, and stream ports.
 */
export class ApiChatAdapter implements ChatReaderPort, ChatWriterPort, ChatStreamPort {
  private readonly http: HttpClient;
  private readonly ws: WorkbenchWsClient;

  constructor(http: HttpClient, ws: WorkbenchWsClient) {
    this.http = http;
    this.ws = ws;
  }

  listChats(): Promise<ChatSummary[]> {
    return this.http.get<ChatSummary[]>('/chats');
  }

  getChat(id: string): Promise<ChatThread> {
    return this.http.get<ChatThread>(`/chats/${encodeURIComponent(id)}`);
  }

  listCommands(chatId: string): Promise<PiSlashCommand[]> {
    return this.http.get<PiSlashCommand[]>(`/chats/${encodeURIComponent(chatId)}/commands`);
  }

  async getContextUsage(chatId: string): Promise<ContextUsage | null> {
    const res = await this.http.get<{ usage: ContextUsage | null }>(
      `/chats/${encodeURIComponent(chatId)}/context-usage`,
    );
    return res.usage ?? null;
  }

  getPiStatus(): Promise<PiRuntimeInfo> {
    return this.http.get<PiRuntimeInfo>('/pi/status');
  }

  createChat(title?: string): Promise<ChatThread> {
    const trimmed = title?.trim();
    return this.http.post<ChatThread>('/chats', trimmed ? { title: trimmed } : {});
  }

  async renameChat(id: string, title: string): Promise<ChatSummary> {
    const trimmed = title.trim();
    if (!trimmed) {
      return Promise.reject(new Error('Chat title cannot be empty.'));
    }
    const updated = await this.updateChat(id, { title: trimmed });
    const last = updated.messages[updated.messages.length - 1];
    return {
      id: updated.id,
      title: updated.title,
      workspacePath: updated.workspacePath,
      thinkingLevel: updated.thinkingLevel,
      updatedAt: updated.updatedAt,
      preview: last?.content ?? '',
      messageCount: updated.messages.length,
    };
  }

  updateChat(id: string, patch: ChatConfigUpdate): Promise<ChatThread> {
    return this.http.patch<ChatThread>(`/chats/${encodeURIComponent(id)}`, patch);
  }

  deleteChat(id: string): Promise<void> {
    return this.http.delete(`/chats/${encodeURIComponent(id)}`);
  }

  async sendMessage(chatId: string, content: string, handlers: ChatStreamHandlers): Promise<void> {
    const trimmed = content.trim();
    if (!trimmed) {
      throw new Error('Message content cannot be empty.');
    }

    if (handlers.signal.aborted) {
      return;
    }

    return new Promise<void>((resolve, reject) => {
      let settled = false;

      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        unsubscribe();
        handlers.signal.removeEventListener('abort', onAbort);
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      };

      const onAbort = () => {
        void this.ws.send({ type: 'chat.cancel', chatId }).catch(() => {});
        finish();
      };

      const unsubscribe = this.ws.subscribe((serverEvent) => {
        if (serverEvent.type === 'error') {
          finish(new Error(serverEvent.message));
          return;
        }
        if (serverEvent.type !== 'chat.event') return;

        const chatEvent = serverEvent.event;
        if (chatEvent.chatId !== chatId) return;

        handlers.onEvent(chatEvent);

        if (
          chatEvent.type === 'run_completed' ||
          chatEvent.type === 'run_cancelled' ||
          chatEvent.type === 'run_failed'
        ) {
          finish();
        }
      });

      handlers.signal.addEventListener('abort', onAbort, { once: true });

      void this.ws
        .send({ type: 'chat.prompt', chatId, content: trimmed })
        .catch((err: unknown) => {
          finish(err instanceof Error ? err : new Error('Failed to send prompt to backend.'));
        });
    });
  }

  steer(chatId: string, content: string): Promise<void> {
    const trimmed = content.trim();
    if (!trimmed) return Promise.resolve();
    return this.ws.send({ type: 'chat.steer', chatId, content: trimmed });
  }

  followUp(chatId: string, content: string): Promise<void> {
    const trimmed = content.trim();
    if (!trimmed) return Promise.resolve();
    return this.ws.send({ type: 'chat.follow_up', chatId, content: trimmed });
  }

  clearQueue(chatId: string): Promise<void> {
    return this.ws.send({ type: 'chat.clear_queue', chatId });
  }

  respondToUiPrompt(chatId: string, response: PiUiPromptResponse): Promise<void> {
    return this.ws.send({ type: 'chat.ui_response', chatId, response });
  }
}

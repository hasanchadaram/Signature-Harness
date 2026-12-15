import type {
  ChatConfigUpdate,
  ChatMessage,
  ChatSummary,
  ChatThread,
  ContextUsage,
  ExecutionStep,
  PiUiPromptResponse,
} from '@/core/domain/chat';
import type { PiRuntimeInfo, PiSlashCommand } from '@/core/domain/pi';
import type {
  ChatReaderPort,
  ChatStreamHandlers,
  ChatStreamPort,
  ChatWriterPort,
} from '@/core/ports/chatPort';

function summarize(thread: ChatThread): ChatSummary {
  const last = thread.messages[thread.messages.length - 1];
  return {
    id: thread.id,
    title: thread.title,
    workspacePath: thread.workspacePath,
    thinkingLevel: thread.thinkingLevel,
    updatedAt: thread.updatedAt,
    preview: last?.content ?? '',
    messageCount: thread.messages.length,
  };
}

export class FakeChatAdapter implements ChatReaderPort, ChatWriterPort, ChatStreamPort {
  private readonly threads = new Map<string, ChatThread>();
  private counter = 0;
  private readonly contextUsage = new Map<string, ContextUsage>();
  readonly steered: string[] = [];
  readonly followedUp: string[] = [];
  readonly uiResponses: PiUiPromptResponse[] = [];
  private activeHandlers: ChatStreamHandlers | null = null;

  constructor(initialThreads: ChatThread[] = []) {
    for (const thread of initialThreads) {
      this.threads.set(thread.id, structuredClone(thread));
    }
  }

  async listChats(): Promise<ChatSummary[]> {
    return Array.from(this.threads.values()).map(summarize);
  }

  async getChat(id: string): Promise<ChatThread> {
    const thread = this.threads.get(id);
    if (!thread) throw new Error(`Chat "${id}" not found.`);
    return structuredClone(thread);
  }

  async listCommands(): Promise<PiSlashCommand[]> {
    return [
      { name: 'review', description: 'Review current git diff', source: 'prompt' },
      { name: 'compact', description: 'Compact session context', source: 'extension' },
    ];
  }

  async getContextUsage(chatId: string): Promise<ContextUsage | null> {
    return this.contextUsage.get(chatId) ?? null;
  }

  async getPiStatus(): Promise<PiRuntimeInfo> {
    return {
      available: true,
      version: '1.7.0',
      executable: 'pi-launcher.js',
      agentDir: 'C:/Users/hasan/.pi/agent',
      sessionDir: 'C:/LocalAppData/pi-sessions',
      defaultWorkspace: 'C:/AI/Signature-Harness-1.0.0',
    };
  }

  async createChat(title = 'New Chat'): Promise<ChatThread> {
    this.counter += 1;
    const now = new Date().toISOString();
    const created: ChatThread = {
      id: `fake-chat-${this.counter}`,
      title,
      workspacePath: 'C:/AI/Signature-Harness-1.0.0',
      thinkingLevel: 'low',
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    this.threads.set(created.id, created);
    return structuredClone(created);
  }

  async renameChat(id: string, title: string): Promise<ChatSummary> {
    const updated = await this.updateChat(id, { title });
    return summarize(updated);
  }

  async updateChat(id: string, patch: ChatConfigUpdate): Promise<ChatThread> {
    const thread = this.threads.get(id);
    if (!thread) throw new Error(`Chat "${id}" not found.`);
    if (patch.title !== undefined) thread.title = patch.title.trim();
    if (patch.workspacePath !== undefined) thread.workspacePath = patch.workspacePath.trim();
    if (patch.thinkingLevel !== undefined) thread.thinkingLevel = patch.thinkingLevel;
    thread.updatedAt = new Date().toISOString();
    return structuredClone(thread);
  }

  async deleteChat(id: string): Promise<void> {
    if (!this.threads.delete(id)) {
      throw new Error(`Chat "${id}" not found.`);
    }
  }

  async sendMessage(chatId: string, content: string, handlers: ChatStreamHandlers): Promise<void> {
    const thread = this.threads.get(chatId);
    if (!thread) throw new Error(`Chat "${chatId}" not found.`);

    this.activeHandlers = handlers;
    const now = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content,
      createdAt: now,
    };
    thread.messages.push(userMsg);

    const assistantId = `a-${Date.now()}`;
    const step: ExecutionStep = {
      id: 'step-1',
      kind: 'tool_call',
      label: 'powershell',
      toolName: 'powershell',
      argsSummary: 'npm test',
      output: 'All tests passed.',
      status: 'completed',
      durationMs: 42,
    };

    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: `Reply: ${content}`,
      createdAt: now,
      status: 'completed',
      steps: [step],
    };

    handlers.onEvent({ type: 'run_started', chatId, messageId: assistantId, createdAt: now });
    if (handlers.signal.aborted) {
      assistantMsg.status = 'cancelled';
      assistantMsg.content = '';
      thread.messages.push(assistantMsg);
      handlers.onEvent({ type: 'run_cancelled', chatId, messageId: assistantId });
      this.activeHandlers = null;
      return;
    }

    handlers.onEvent({
      type: 'status_updated',
      chatId,
      key: 'tok-speed',
      text: '48.2 tok/s',
    });
    const usage: ContextUsage = { tokens: 12000, contextWindow: 65536, percent: 18.3 };
    this.contextUsage.set(chatId, usage);
    handlers.onEvent({ type: 'context_updated', chatId, usage });
    handlers.onEvent({ type: 'step_updated', chatId, messageId: assistantId, step });
    handlers.onEvent({ type: 'token_delta', chatId, messageId: assistantId, delta: assistantMsg.content });
    thread.messages.push(assistantMsg);
    handlers.onEvent({ type: 'run_completed', chatId, messageId: assistantId });
    this.activeHandlers = null;
  }

  async steer(chatId: string, content: string): Promise<void> {
    this.steered.push(content);
    this.activeHandlers?.onEvent({
      type: 'queue_updated',
      chatId,
      queue: { steering: [...this.steered], followUp: [...this.followedUp] },
    });
  }

  async followUp(chatId: string, content: string): Promise<void> {
    this.followedUp.push(content);
    this.activeHandlers?.onEvent({
      type: 'queue_updated',
      chatId,
      queue: { steering: [...this.steered], followUp: [...this.followedUp] },
    });
  }

  async clearQueue(chatId: string): Promise<void> {
    this.steered.length = 0;
    this.followedUp.length = 0;
    this.activeHandlers?.onEvent({
      type: 'queue_updated',
      chatId,
      queue: { steering: [], followUp: [] },
    });
  }

  async respondToUiPrompt(chatId: string, response: PiUiPromptResponse): Promise<void> {
    this.uiResponses.push(response);
    this.activeHandlers?.onEvent({
      type: 'ui_prompt_resolved',
      chatId,
      promptId: response.promptId,
    });
  }
}

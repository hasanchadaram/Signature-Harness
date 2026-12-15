import type {
  ChatConfigUpdate,
  ChatStreamEvent,
  ChatSummary,
  ChatThread,
  ContextUsage,
  PiUiPromptResponse,
} from '@/core/domain/chat';
import type { PiRuntimeInfo, PiSlashCommand } from '@/core/domain/pi';

/** Read-only query contract for listing and loading chat threads. */
export interface ChatReaderPort {
  listChats(): Promise<ChatSummary[]>;
  getChat(id: string): Promise<ChatThread>;
  listCommands(chatId: string): Promise<PiSlashCommand[]>;
  /** Last known context-window fill for a chat; null until a turn has run. */
  getContextUsage(chatId: string): Promise<ContextUsage | null>;
  getPiStatus(): Promise<PiRuntimeInfo>;
}

/** Mutation contract for creating, updating, renaming, and deleting chat threads. */
export interface ChatWriterPort {
  createChat(title?: string): Promise<ChatThread>;
  renameChat(id: string, title: string): Promise<ChatSummary>;
  updateChat(id: string, patch: ChatConfigUpdate): Promise<ChatThread>;
  deleteChat(id: string): Promise<void>;
}

export interface ChatStreamHandlers {
  onEvent: (event: ChatStreamEvent) => void;
  signal: AbortSignal;
}

/** Streaming execution contract for sending prompts, steering, follow-ups, and UI prompt replies. */
export interface ChatStreamPort {
  sendMessage(chatId: string, content: string, handlers: ChatStreamHandlers): Promise<void>;
  steer(chatId: string, content: string): Promise<void>;
  followUp(chatId: string, content: string): Promise<void>;
  clearQueue(chatId: string): Promise<void>;
  respondToUiPrompt(chatId: string, response: PiUiPromptResponse): Promise<void>;
}

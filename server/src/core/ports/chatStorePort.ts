import type {
  ChatConfigUpdate,
  ChatMessage,
  ChatSummary,
  ChatThread,
  PiThinkingLevel,
} from '@signature-harness/contracts';

export interface ChatMetadataReaderPort {
  listChats(): ChatSummary[];
  getChat(id: string): ChatThread | null;
}

export interface ChatMetadataWriterPort {
  createChat(input: {
    id: string;
    title: string;
    workspacePath: string;
    thinkingLevel: PiThinkingLevel;
  }): ChatThread;
  updateChat(id: string, patch: ChatConfigUpdate & { piSessionFile?: string }): ChatThread;
  deleteChat(id: string): boolean;
}

export interface ChatMessageStorePort {
  appendMessage(chatId: string, message: ChatMessage): void;
  updateMessage(chatId: string, message: ChatMessage): void;
  reconcileInterruptedRuns?(reason: string): number;
}

export interface ChatStorePort
  extends ChatMetadataReaderPort,
    ChatMetadataWriterPort,
    ChatMessageStorePort {}

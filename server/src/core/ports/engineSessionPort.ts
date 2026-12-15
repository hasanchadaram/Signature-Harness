import type {
  ChatStreamEvent,
  ContextUsage,
  PiRuntimeInfo,
  PiSlashCommand,
  PiThinkingLevel,
  PiUiPrompt,
  PiUiPromptResponse,
} from '@signature-harness/contracts';
import type { AgentSessionEvent } from '@signature-harness/engine';
import type { EngineModelDescriptor } from './inferenceSchedulerPort.js';

export type EngineSessionEventListener = (event: AgentSessionEvent) => void;

export interface EngineUiHandler {
  onStatus(key: string, text: string | undefined): void;
  onWidget(
    key: string,
    lines: string[] | undefined,
    placement?: 'aboveEditor' | 'belowEditor',
  ): void;
  onNotify(message: string, notifyType: 'info' | 'warning' | 'error'): void;
  onUiPrompt(prompt: PiUiPrompt): Promise<PiUiPromptResponse>;
}

export interface EngineAcquireOptions {
  chatId: string;
  cwd: string;
  sessionFile?: string;
}

export interface EngineSessionPort {
  readonly chatId: string;
  readonly cwd: string;
  readonly sessionFile: string | undefined;
  readonly isAlive: boolean;
  subscribe(listener: EngineSessionEventListener): () => void;
  setUiHandler(handler: EngineUiHandler | null): void;
  syncModel(model: EngineModelDescriptor, thinkingLevel: PiThinkingLevel): Promise<void>;
  prompt(content: string): Promise<void>;
  steer(content: string): Promise<void>;
  followUp(content: string): Promise<void>;
  clearQueue(): { steering: string[]; followUp: string[] };
  abort(): Promise<void>;
  listCommands(): PiSlashCommand[];
  getContextUsage(): ContextUsage | null;
  dispose(): Promise<void>;
}

export interface EngineSessionPoolPort {
  getRuntimeInfo(): Promise<PiRuntimeInfo>;
  acquire(options: EngineAcquireOptions): Promise<EngineSessionPort>;
  releaseChat(chatId: string): Promise<void>;
  reapIdle(): Promise<void>;
  disposeAll(): Promise<void>;
}

export type EngineStreamEventEmit = (event: ChatStreamEvent) => void;

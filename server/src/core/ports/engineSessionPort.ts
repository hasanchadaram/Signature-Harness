import type {
  ChatMessageBlock,
  ChatStreamEvent,
  ContextUsage,
  ExecutionStep,
  PiRuntimeInfo,
  PiSlashCommand,
  PiThinkingLevel,
  PiUiPrompt,
  PiUiPromptResponse,
} from '@signature-harness/contracts';
import type { EngineModelDescriptor } from './inferenceSchedulerPort.js';

export type EngineStreamEventEmit = (event: ChatStreamEvent) => void;

export interface EngineTurnRequest {
  messageId: string;
  content: string;
  contextWindow: number | null;
  onEvent: EngineStreamEventEmit;
}

export interface EngineTurnResult {
  text: string;
  steps: ExecutionStep[];
  blocks?: ChatMessageBlock[];
  error: string | null;
  aborted: boolean;
  failedWithException?: boolean;
}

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
  setUiHandler(handler: EngineUiHandler | null): void;
  syncModel(model: EngineModelDescriptor, thinkingLevel: PiThinkingLevel): Promise<void>;
  runTurn(request: EngineTurnRequest): Promise<EngineTurnResult>;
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

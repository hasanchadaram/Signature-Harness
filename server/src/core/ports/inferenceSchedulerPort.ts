export interface EngineModelCost {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export type EngineModelInputModality = 'text' | 'image';

export interface EngineModelDescriptor {
  id: string;
  name: string;
  api: string;
  provider: string;
  baseUrl: string;
  reasoning: boolean;
  input: EngineModelInputModality[];
  cost: EngineModelCost;
  contextWindow: number;
  maxTokens: number;
}

export interface InferenceSlotOptions {
  signal?: AbortSignal;
}

/**
 * Resolves the active Harness-managed local model into an in-memory engine descriptor
 * and provides the concurrency/wake gate for Phase 2 scheduling.
 */
export interface InferenceSchedulerPort {
  resolveActiveModel(): EngineModelDescriptor;
  getActiveContextWindow(): number | null;
  acquireInferenceSlot(options?: InferenceSlotOptions): Promise<() => void>;
}

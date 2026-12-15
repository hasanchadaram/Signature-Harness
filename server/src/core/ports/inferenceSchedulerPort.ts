import type { Model } from '@signature-harness/ai';

export type EngineModelDescriptor = Model<'openai-completions'>;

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

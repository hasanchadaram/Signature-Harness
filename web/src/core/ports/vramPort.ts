import type { VramSnapshot } from '@/core/domain/vram';

export type VramSnapshotListener = (snapshot: VramSnapshot) => void;

/** Read and subscription contract for GPU VRAM and harness-initiated model residency. */
export interface VramTelemetryPort {
  getSnapshot(): Promise<VramSnapshot>;
  subscribe(listener: VramSnapshotListener): () => void;
}

/** Control contract for unloading harness-initiated models from VRAM. */
export interface VramControlPort {
  unloadModel(modelId: string): Promise<VramSnapshot>;
  unloadAllIdle(): Promise<VramSnapshot>;
}

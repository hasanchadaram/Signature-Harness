import type { ManagedModelResidency, VramSnapshot } from '@/core/domain/vram';
import type { VramControlPort, VramSnapshotListener, VramTelemetryPort } from '@/core/ports/vramPort';

export class FakeVramAdapter implements VramTelemetryPort, VramControlPort {
  private readonly totalMib: number;
  private readonly reservedMib: number;
  private readonly deviceName: string;
  private models: ManagedModelResidency[];
  private readonly listeners = new Set<VramSnapshotListener>();

  constructor(options?: {
    totalMib?: number;
    reservedMib?: number;
    deviceName?: string;
    initialModels?: ManagedModelResidency[];
  }) {
    this.totalMib = options?.totalMib ?? 24_576;
    this.reservedMib = options?.reservedMib ?? 1_024;
    this.deviceName = options?.deviceName ?? 'NVIDIA GeForce RTX 4090';
    this.models = (options?.initialModels ?? []).map((m) => ({ ...m }));
  }

  async getSnapshot(): Promise<VramSnapshot> {
    return this.snapshot();
  }

  subscribe(listener: VramSnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async unloadModel(modelId: string): Promise<VramSnapshot> {
    const target = this.models.find((m) => m.id === modelId);
    if (!target) throw new Error(`Model "${modelId}" not found.`);
    if (!target.canUnload || target.state === 'busy') {
      throw new Error(target.unloadBlockedReason ?? 'Model is busy.');
    }
    this.models = this.models.filter((m) => m.id !== modelId);
    const snap = this.snapshot();
    for (const listener of this.listeners) listener(snap);
    return snap;
  }

  async unloadAllIdle(): Promise<VramSnapshot> {
    this.models = this.models.filter((m) => !(m.canUnload && m.state === 'idle'));
    const snap = this.snapshot();
    for (const listener of this.listeners) listener(snap);
    return snap;
  }

  private snapshot(): VramSnapshot {
    const usedMib = this.models.reduce((sum, m) => sum + m.vramMib, 0);
    const freeMib = Math.max(0, this.totalMib - Math.min(this.totalMib, usedMib + this.reservedMib));
    return {
      device: {
        name: this.deviceName,
        totalMib: this.totalMib,
        usedMib,
        reservedMib: this.reservedMib,
        freeMib,
      },
      models: this.models.map((m) => ({ ...m })),
      updatedAt: new Date().toISOString(),
    };
  }
}

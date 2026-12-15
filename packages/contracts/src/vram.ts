export type ModelResidencyState = 'loading' | 'idle' | 'busy' | 'unloading';

export interface GpuDeviceTelemetry {
  name: string;
  totalMib: number;
  usedMib: number;
  reservedMib: number;
  freeMib: number;
  temperatureC?: number;
}

export interface ManagedModelResidency {
  id: string;
  modelName: string;
  backend: string;
  role: string;
  vramMib: number;
  state: ModelResidencyState;
  initiatedByHarness: true;
  canUnload: boolean;
  unloadBlockedReason?: string;
  loadedAt: string;
}

export interface VramSnapshot {
  device: GpuDeviceTelemetry | null;
  models: ManagedModelResidency[];
  updatedAt: string;
}

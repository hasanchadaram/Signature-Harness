import type { GpuDeviceTelemetry } from '@signature-harness/contracts';

export interface GpuProcessMemory {
  pid: number;
  usedMib: number;
}

export interface GpuTelemetrySnapshot {
  device: GpuDeviceTelemetry | null;
  processes: GpuProcessMemory[];
}

export interface GpuTelemetryPort {
  readTelemetry(): Promise<GpuTelemetrySnapshot>;
}

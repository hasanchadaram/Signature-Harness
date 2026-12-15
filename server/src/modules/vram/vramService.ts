import type { ManagedModelResidency, VramSnapshot } from '@signature-harness/contracts';
import { ConflictError, NotFoundError } from '../../core/errors.js';
import type { ResidencyProvider } from '../../core/extensions/contracts.js';
import type { GpuTelemetryPort } from '../../core/ports/vramPort.js';

export class VramService {
  private readonly gpuTelemetry: GpuTelemetryPort;
  private readonly getProviders: () => readonly ResidencyProvider[];

  constructor(
    gpuTelemetry: GpuTelemetryPort,
    getProviders: () => readonly ResidencyProvider[],
  ) {
    this.gpuTelemetry = gpuTelemetry;
    this.getProviders = getProviders;
  }

  async getSnapshot(): Promise<VramSnapshot> {
    const telemetry = await this.gpuTelemetry.readTelemetry();
    const vramByPid = new Map<number, number>();
    for (const proc of telemetry.processes) {
      vramByPid.set(proc.pid, (vramByPid.get(proc.pid) ?? 0) + proc.usedMib);
    }

    const providerLists = await Promise.all(
      this.getProviders().map((p) => p.listResidencies(vramByPid)),
    );
    const models: ManagedModelResidency[] = providerLists.flat();

    let device = telemetry.device;
    if (device) {
      const harnessUsedMib = Math.min(
        device.totalMib,
        models.reduce((sum, model) => sum + Math.max(0, model.vramMib), 0),
      );
      const systemDriverMib = Math.max(0, device.totalMib - device.freeMib - harnessUsedMib);
      device = {
        ...device,
        usedMib: harnessUsedMib,
        reservedMib: systemDriverMib,
      };
    }

    return {
      device,
      models,
      updatedAt: new Date().toISOString(),
    };
  }

  async unloadModel(modelId: string): Promise<VramSnapshot> {
    const snap = await this.getSnapshot();
    const target = snap.models.find((m) => m.id === modelId);
    if (!target) {
      throw new NotFoundError(`Loaded model "${modelId}" not found.`);
    }
    if (!target.canUnload) {
      throw new ConflictError(target.unloadBlockedReason ?? 'Model is busy and cannot be unloaded.');
    }
    for (const provider of this.getProviders()) {
      if (await provider.unloadModel(modelId)) {
        break;
      }
    }
    return this.getSnapshot();
  }

  async unloadAllIdle(): Promise<VramSnapshot> {
    for (const provider of this.getProviders()) {
      await provider.unloadAllIdle();
    }
    return this.getSnapshot();
  }
}

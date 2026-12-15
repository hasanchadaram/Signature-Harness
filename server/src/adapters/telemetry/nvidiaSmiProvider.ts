import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GpuDeviceTelemetry } from '@signature-harness/contracts';
import type {
  GpuProcessMemory,
  GpuTelemetryPort,
  GpuTelemetrySnapshot,
} from '../../core/ports/vramPort.js';

const execFileAsync = promisify(execFile);

export function parseNvidiaSmiGpuLine(raw: string): GpuDeviceTelemetry | null {
  const firstLine = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return null;

  const parts = firstLine.split(',').map((p) => p.trim());
  if (parts.length < 4) return null;

  const name = parts[0];
  const usedMib = Number.parseFloat(parts[1]);
  const totalMib = Number.parseFloat(parts[2]);
  const freeMib = Number.parseFloat(parts[3]);
  if (!name || !Number.isFinite(usedMib) || !Number.isFinite(totalMib) || !Number.isFinite(freeMib)) {
    return null;
  }

  let reservedMib = Math.max(0, Math.round(totalMib - usedMib - freeMib));
  let temp = Number.NaN;

  if (parts.length >= 6) {
    const parsedReserved = Number.parseFloat(parts[4]);
    if (Number.isFinite(parsedReserved)) {
      reservedMib = Math.max(0, Math.round(parsedReserved));
    }
    temp = Number.parseFloat(parts[5]);
  } else if (parts[4] !== undefined) {
    temp = Number.parseFloat(parts[4]);
  }

  return {
    name,
    totalMib: Math.round(totalMib),
    usedMib: Math.round(usedMib),
    reservedMib,
    freeMib: Math.round(freeMib),
    ...(Number.isFinite(temp) ? { temperatureC: Math.round(temp) } : {}),
  };
}

export function parseNvidiaSmiAppsLines(raw: string): GpuProcessMemory[] {
  const out: GpuProcessMemory[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(',').map((p) => p.trim());
    if (parts.length < 2) continue;
    const pid = Number.parseInt(parts[0], 10);
    const usedMib = Number.parseFloat(parts[1]);
    if (Number.isInteger(pid) && pid > 0 && Number.isFinite(usedMib)) {
      out.push({ pid, usedMib: Math.round(usedMib) });
    }
  }
  return out;
}

export function hasUnreportedComputeApps(raw: string): boolean {
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(',').map((p) => p.trim());
    if (parts.length < 2) continue;
    const pid = Number.parseInt(parts[0], 10);
    const usedMib = Number.parseFloat(parts[1]);
    if (Number.isInteger(pid) && pid > 0 && !Number.isFinite(usedMib)) {
      return true;
    }
  }
  return false;
}

export function parseWindowsGpuProcessMemoryLines(raw: string): GpuProcessMemory[] {
  const bytesByPid = new Map<number, number>();
  for (const rawLine of raw.split(/\r?\n/)) {
    const tabIdx = rawLine.indexOf('\t');
    if (tabIdx === -1) continue;
    const instance = rawLine.slice(0, tabIdx).trim();
    const cookedBytes = Number.parseFloat(rawLine.slice(tabIdx + 1).trim());
    if (!Number.isFinite(cookedBytes) || cookedBytes <= 0) continue;

    const match = /^pid_(\d+)_/i.exec(instance);
    if (!match) continue;
    const pid = Number.parseInt(match[1], 10);
    if (!Number.isInteger(pid) || pid <= 0) continue;

    bytesByPid.set(pid, (bytesByPid.get(pid) ?? 0) + cookedBytes);
  }

  const out: GpuProcessMemory[] = [];
  for (const [pid, totalBytes] of bytesByPid.entries()) {
    const usedMib = Math.round(totalBytes / (1024 * 1024));
    if (usedMib > 0) {
      out.push({ pid, usedMib });
    }
  }
  return out;
}

export class NvidiaSmiProvider implements GpuTelemetryPort {
  async readTelemetry(): Promise<GpuTelemetrySnapshot> {
    try {
      const [gpuRes, appsRes] = await Promise.all([
        execFileAsync(
          'nvidia-smi',
          [
            '--query-gpu=name,memory.used,memory.total,memory.free,memory.reserved,temperature.gpu',
            '--format=csv,noheader,nounits',
          ],
          { windowsHide: true, timeout: 4_000 },
        ),
        execFileAsync(
          'nvidia-smi',
          ['--query-compute-apps=pid,used_gpu_memory', '--format=csv,noheader,nounits'],
          { windowsHide: true, timeout: 4_000 },
        ).catch(() => ({ stdout: '' })),
      ]);

      const device = parseNvidiaSmiGpuLine(gpuRes.stdout);
      const processes = parseNvidiaSmiAppsLines(appsRes.stdout);

      if (
        process.platform === 'win32' &&
        (hasUnreportedComputeApps(appsRes.stdout) ||
          (processes.length === 0 && (device?.usedMib ?? 0) > 0))
      ) {
        const pdhProcesses = await this.readWindowsPdhProcessMemory();
        const existingPids = new Set(processes.map((p) => p.pid));
        for (const proc of pdhProcesses) {
          if (!existingPids.has(proc.pid)) {
            processes.push(proc);
            existingPids.add(proc.pid);
          }
        }
      }

      return { device, processes };
    } catch {
      return { device: null, processes: [] };
    }
  }

  private async readWindowsPdhProcessMemory(): Promise<GpuProcessMemory[]> {
    try {
      const { stdout } = await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          "(Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples | ForEach-Object { \"$($_.InstanceName)`t$($_.CookedValue)\" }",
        ],
        { windowsHide: true, timeout: 5_000 },
      );
      return parseWindowsGpuProcessMemoryLines(stdout);
    } catch {
      return [];
    }
  }
}

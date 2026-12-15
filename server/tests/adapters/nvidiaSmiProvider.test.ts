import { describe, expect, it } from 'vitest';
import {
  hasUnreportedComputeApps,
  parseNvidiaSmiAppsLines,
  parseNvidiaSmiGpuLine,
  parseWindowsGpuProcessMemoryLines,
} from '../../src/adapters/telemetry/nvidiaSmiProvider.js';

describe('NvidiaSmiProvider parsers', () => {
  it('parses 6-column GPU telemetry with memory.reserved and 5-column legacy fallback', () => {
    const gpu6 = parseNvidiaSmiGpuLine('NVIDIA GeForce RTX 5070 Ti, 15935, 16303, 61, 308, 39.42\n');
    expect(gpu6).toEqual({
      name: 'NVIDIA GeForce RTX 5070 Ti',
      totalMib: 16303,
      usedMib: 15935,
      reservedMib: 308,
      freeMib: 61,
      temperatureC: 39,
    });

    const gpuNaReserved = parseNvidiaSmiGpuLine('NVIDIA GeForce RTX 5070 Ti, 15935, 16303, 61, [N/A], 40\n');
    expect(gpuNaReserved).toEqual({
      name: 'NVIDIA GeForce RTX 5070 Ti',
      totalMib: 16303,
      usedMib: 15935,
      reservedMib: 307,
      freeMib: 61,
      temperatureC: 40,
    });

    const gpu5 = parseNvidiaSmiGpuLine('NVIDIA GeForce RTX 5070 Ti, 1974, 16303, 14329, 44\n');
    expect(gpu5).toEqual({
      name: 'NVIDIA GeForce RTX 5070 Ti',
      totalMib: 16303,
      usedMib: 1974,
      reservedMib: 0,
      freeMib: 14329,
      temperatureC: 44,
    });
  });

  it('parses compute apps, detects WDDM [N/A] apps, and aggregates Windows PDH per-PID counters', () => {
    const apps = parseNvidiaSmiAppsLines('1234, 10240\n5678, 512\n20152, [N/A]\n');
    expect(apps).toEqual([
      { pid: 1234, usedMib: 10240 },
      { pid: 5678, usedMib: 512 },
    ]);

    expect(hasUnreportedComputeApps('20152, [N/A]\n')).toBe(true);
    expect(hasUnreportedComputeApps('1234, 10240\n')).toBe(false);

    const pdh = parseWindowsGpuProcessMemoryLines(
      [
        'pid_20152_luid_0x0_phys_0\t15177200000',
        'pid_20152_luid_0x0_phys_1\t52428800',
        'pid_9999_luid_0x0_phys_0\t0',
        'malformed_line',
      ].join('\n'),
    );
    expect(pdh).toEqual([{ pid: 20152, usedMib: 14524 }]);
  });

  it('returns null / empty arrays for blank or malformed outputs', () => {
    expect(parseNvidiaSmiGpuLine('')).toBeNull();
    expect(parseNvidiaSmiGpuLine('RTX 5070 Ti, N/A, 16303, 0')).toBeNull();
    expect(parseNvidiaSmiAppsLines('')).toEqual([]);
    expect(parseWindowsGpuProcessMemoryLines('')).toEqual([]);
  });
});

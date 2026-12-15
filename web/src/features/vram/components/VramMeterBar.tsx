import type { GpuDeviceTelemetry } from '@/core/domain/vram';
import { formatVram } from '@/shared/utils/format';

export interface VramMeterBarProps {
  device: GpuDeviceTelemetry;
}

export function VramMeterBar({ device }: VramMeterBarProps) {
  const total = Math.max(0, device.totalMib);
  const occupied = Math.min(total, Math.max(0, device.usedMib + device.reservedMib));
  const harnessPct = total > 0 ? Math.min(100, (Math.max(0, device.usedMib) / total) * 100) : 0;
  const reservedPct =
    total > 0 ? Math.min(100 - harnessPct, (Math.max(0, device.reservedMib) / total) * 100) : 0;
  const occupiedPct = total > 0 ? Math.min(100, Math.round((occupied / total) * 100)) : 0;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-ink-primary">{device.name}</span>
          {device.temperatureC !== undefined && (
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
              {device.temperatureC}°C
            </span>
          )}
        </div>
        <span className="font-mono text-xs tabular-nums text-ink-secondary">
          {formatVram(occupied)} / {formatVram(total)} · {formatVram(device.freeMib)} free
        </span>
      </div>

      <div
        role="progressbar"
        aria-label="GPU VRAM usage"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={occupiedPct}
        className="flex h-2.5 w-full overflow-hidden rounded-full border border-border-default bg-well"
      >
        {harnessPct > 0 && (
          <div
            style={{ width: `${harnessPct.toFixed(2)}%` }}
            title={`Harness Active: ${formatVram(device.usedMib)}`}
            className="h-full bg-accent transition-[width] duration-300"
          />
        )}
        {reservedPct > 0 && (
          <div
            style={{ width: `${reservedPct.toFixed(2)}%` }}
            title={`System / Driver: ${formatVram(device.reservedMib)}`}
            className="h-full bg-ink-muted/45 transition-[width] duration-300"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums text-ink-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
          Harness {formatVram(device.usedMib)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-ink-muted/60" aria-hidden="true" />
          System / Driver {formatVram(device.reservedMib)}
        </span>
      </div>
    </div>
  );
}

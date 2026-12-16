import { Cpu } from 'lucide-react';
import { useState } from 'react';
import { useVramMonitor } from '@/features/vram/hooks/useVramMonitor';
import { formatVram } from '@/shared/utils/format';
import { VramInspectorModal } from './VramInspectorModal';

export function VramStatusPill() {
  const [open, setOpen] = useState(false);
  const {
    snapshot,
    loading,
    unloadingTarget,
    error,
    refresh,
    unloadModel,
    unloadAllIdle,
  } = useVramMonitor();

  const device = snapshot?.device;
  const models = snapshot?.models ?? [];
  const occupiedMib = device ? Math.min(device.totalMib, device.usedMib + device.reservedMib) : 0;
  const pct = device && device.totalMib > 0 ? Math.round((occupiedMib / device.totalMib) * 100) : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Inspect VRAM and loaded models"
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-full border border-border-default bg-surface/90 px-2.5 sm:px-3 py-1.5 text-xs text-ink-primary hover:border-accent-border hover:bg-elevated transition-colors cursor-pointer"
      >
        <Cpu className="h-3.5 w-3.5 text-accent shrink-0" />
        <span className="font-mono text-[11px] tabular-nums whitespace-nowrap">
          {device ? (
            <>
              {formatVram(occupiedMib)}
              <span className="hidden sm:inline"> / {formatVram(device.totalMib)}</span>
            </>
          ) : (
            'VRAM —'
          )}
        </span>
        <span
          aria-hidden="true"
          className="hidden sm:block h-1.5 w-12 overflow-hidden rounded-full bg-well"
        >
          <span
            className="block h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${pct}%` }}
          />
        </span>
        <span className="rounded-full bg-accent-tint px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-accent">
          {models.length}
        </span>
      </button>

      <VramInspectorModal
        open={open}
        snapshot={snapshot}
        loading={loading}
        unloadingTarget={unloadingTarget}
        error={error}
        onClose={() => setOpen(false)}
        onRefresh={refresh}
        onUnloadModel={unloadModel}
        onUnloadAllIdle={unloadAllIdle}
      />
    </>
  );
}

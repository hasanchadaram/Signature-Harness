import { PowerOff } from 'lucide-react';
import type { ManagedModelResidency, ModelResidencyState } from '@/core/domain/vram';
import { Badge } from '@/shared/ui/Badge';
import type { BadgeTone } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { formatRelativeTime, formatVram } from '@/shared/utils/format';

export interface ModelResidencyCardProps {
  model: ManagedModelResidency;
  unloading: boolean;
  disabled: boolean;
  onUnload: (modelId: string) => void;
}

const stateTone: Record<ModelResidencyState, BadgeTone> = {
  idle: 'ok',
  busy: 'stream',
  loading: 'warn',
  unloading: 'warn',
};

export function ModelResidencyCard({
  model,
  unloading,
  disabled,
  onUnload,
}: ModelResidencyCardProps) {
  const canClickUnload = model.canUnload && model.state !== 'busy' && !disabled;

  return (
    <div className="rounded-xl border border-border-default bg-elevated/50 p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-ink-primary">{model.modelName}</h3>
          <p className="mt-0.5 text-xs text-ink-secondary">
            {model.role} · <span className="font-mono text-[11px]">{model.backend}</span>
          </p>
        </div>
        <span className="shrink-0 rounded-lg border border-accent-border bg-accent-tint px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-accent">
          {formatVram(model.vramMib)}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={stateTone[model.state]} dot pulse={model.state === 'busy'}>
            {model.state}
          </Badge>
          {model.initiatedByHarness && <Badge tone="accent">Initiated by Harness</Badge>}
          <span className="font-mono text-[11px] text-ink-muted">
            loaded {formatRelativeTime(model.loadedAt)}
          </span>
        </div>

        <Button
          size="sm"
          variant="secondary"
          disabled={!canClickUnload}
          onClick={() => onUnload(model.id)}
          aria-label={`Unload ${model.modelName}`}
        >
          <PowerOff className="h-3.5 w-3.5" />
          {unloading ? 'Unloading...' : 'Unload'}
        </Button>
      </div>

      {model.state === 'busy' && (
        <p className="font-mono text-[11px] text-ink-muted">
          {model.unloadBlockedReason ?? 'Model is currently executing a run and cannot be unloaded.'}
        </p>
      )}
    </div>
  );
}

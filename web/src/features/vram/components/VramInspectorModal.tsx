import { RefreshCw, Trash2 } from 'lucide-react';
import type { VramSnapshot } from '@/core/domain/vram';
import { ModelResidencyCard } from './ModelResidencyCard';
import { VramMeterBar } from './VramMeterBar';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';

export interface VramInspectorModalProps {
  open: boolean;
  snapshot: VramSnapshot | null;
  loading: boolean;
  unloadingTarget: string | null;
  error: string | null;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onUnloadModel: (modelId: string) => Promise<void>;
  onUnloadAllIdle: () => Promise<void>;
}

export function VramInspectorModal({
  open,
  snapshot,
  loading,
  unloadingTarget,
  error,
  onClose,
  onRefresh,
  onUnloadModel,
  onUnloadAllIdle,
}: VramInspectorModalProps) {
  const models = snapshot?.models ?? [];
  const hasIdleUnloadable = models.some((m) => m.canUnload && m.state === 'idle');
  const busy = loading || unloadingTarget !== null;

  return (
    <Modal
      open={open}
      title="VRAM & Harness Models"
      description="Live GPU memory footprint for models initiated by Signature Harness."
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-border-default bg-well/70 p-3.5 space-y-3">
          {snapshot?.device ? (
            <VramMeterBar device={snapshot.device} />
          ) : (
            <p className="text-xs text-ink-muted">
              {loading ? 'Checking GPU telemetry...' : 'GPU telemetry unavailable.'}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void onRefresh()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            {hasIdleUnloadable && (
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={() => void onUnloadAllIdle()}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {unloadingTarget === 'all' ? 'Unloading...' : 'Unload all idle'}
              </Button>
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger">
            {error}
          </p>
        )}

        {models.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border-default py-6 text-center text-xs text-ink-muted">
            No harness-initiated models are currently resident in VRAM.
          </p>
        ) : (
          <div className="space-y-2.5">
            {models.map((model) => (
              <ModelResidencyCard
                key={model.id}
                model={model}
                unloading={unloadingTarget === model.id}
                disabled={busy}
                onUnload={(id) => void onUnloadModel(id)}
              />
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

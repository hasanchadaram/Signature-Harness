import { Box } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useModelLifecycle } from '@/core/container/AppServicesContext';
import type { ActiveModelStatus } from '@/core/domain/models';
import { cn } from '@/shared/utils/cn';

export interface ActiveModelPillProps {
  onOpenModels: () => void;
}

export function ActiveModelPill({ onOpenModels }: ActiveModelPillProps) {
  const lifecycle = useModelLifecycle();
  const [status, setStatus] = useState<ActiveModelStatus>({ state: 'unloaded', generation: 0 });

  useEffect(() => {
    let active = true;
    void lifecycle
      .getStatus()
      .then((res) => {
        if (active) setStatus(res.status);
      })
      .catch(() => {});

    const unsubscribe = lifecycle.subscribeStatus((next) => {
      if (active) setStatus(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [lifecycle]);

  const dotClass =
    status.state === 'loaded'
      ? 'bg-ok'
      : status.state === 'loading' || status.state === 'unloading'
        ? 'bg-stream animate-pulse'
        : status.state === 'error'
          ? 'bg-danger'
          : 'bg-warn';

  const label =
    status.state === 'loaded'
      ? status.profileName ?? 'Model ready'
      : status.state === 'loading'
        ? `Loading ${status.profileName ?? ''}...`
        : status.state === 'unloading'
          ? 'Unloading...'
          : status.state === 'error'
            ? 'Model error'
            : 'No model';

  return (
    <button
      type="button"
      onClick={onOpenModels}
      aria-label="Manage local models"
      className="inline-flex min-h-9 max-w-[120px] sm:max-w-[200px] items-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-full border border-border-default bg-surface/90 px-2.5 sm:px-3 py-1.5 text-xs text-ink-primary hover:border-accent-border hover:bg-elevated transition-colors cursor-pointer"
    >
      <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)} />
      <Box className="hidden sm:block h-3.5 w-3.5 shrink-0 text-accent" />
      <span className="truncate font-mono text-[11px]">{label}</span>
    </button>
  );
}

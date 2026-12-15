import { useCallback, useEffect, useState } from 'react';
import type { VramSnapshot } from '@/core/domain/vram';
import { useVramControl, useVramTelemetry } from '@/core/container/AppServicesContext';

export interface UseVramMonitorResult {
  snapshot: VramSnapshot | null;
  loading: boolean;
  unloadingTarget: string | null;
  error: string | null;
  refresh: () => Promise<void>;
  unloadModel: (modelId: string) => Promise<void>;
  unloadAllIdle: () => Promise<void>;
}

export function useVramMonitor(): UseVramMonitorResult {
  const telemetry = useVramTelemetry();
  const control = useVramControl();
  const [snapshot, setSnapshot] = useState<VramSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [unloadingTarget, setUnloadingTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await telemetry.getSnapshot();
      setSnapshot(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch VRAM telemetry.');
    } finally {
      setLoading(false);
    }
  }, [telemetry]);

  useEffect(() => {
    void refresh();
    return telemetry.subscribe((next) => {
      setSnapshot(next);
    });
  }, [telemetry, refresh]);

  const unloadModel = useCallback(
    async (modelId: string) => {
      setError(null);
      setUnloadingTarget(modelId);
      try {
        const updated = await control.unloadModel(modelId);
        setSnapshot(updated);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to unload model.');
      } finally {
        setUnloadingTarget(null);
      }
    },
    [control],
  );

  const unloadAllIdle = useCallback(async () => {
    setError(null);
    setUnloadingTarget('all');
    try {
      const updated = await control.unloadAllIdle();
      setSnapshot(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unload idle models.');
    } finally {
      setUnloadingTarget(null);
    }
  }, [control]);

  return {
    snapshot,
    loading,
    unloadingTarget,
    error,
    refresh,
    unloadModel,
    unloadAllIdle,
  };
}

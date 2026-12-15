import { useCallback, useEffect, useState } from 'react';
import { useModelCatalog, useModelLifecycle } from '@/core/container/AppServicesContext';
import type {
  ActiveModelStatus,
  BasaltConfigInspection,
  EngineBuild,
  EngineBuildCreate,
  EngineBuildUpdate,
  ModelLogEntry,
  ModelProfile,
  ModelProfileCreate,
  ModelProfileUpdate,
  ModelScanResult,
} from '@/core/domain/models';

export interface UseModelsManagerResult {
  builds: EngineBuild[];
  profiles: ModelProfile[];
  status: ActiveModelStatus;
  logs: ModelLogEntry[];
  scanResult: ModelScanResult | null;
  defaultSearchDirs: string[];
  runtimeTypes: string[];
  loading: boolean;
  busyAction: string | null;
  error: string | null;
  refresh: () => Promise<void>;
  createBuild: (input: EngineBuildCreate) => Promise<EngineBuild>;
  updateBuild: (id: string, patch: EngineBuildUpdate) => Promise<void>;
  deleteBuild: (id: string) => Promise<void>;
  createProfile: (input: ModelProfileCreate) => Promise<ModelProfile>;
  updateProfile: (id: string, patch: ModelProfileUpdate) => Promise<void>;
  duplicateProfile: (id: string, name?: string) => Promise<void>;
  deleteProfile: (id: string) => Promise<void>;
  scanDirectory: (directory: string) => Promise<void>;
  inspectBasaltConfig: (configPath: string) => Promise<BasaltConfigInspection>;
  loadProfile: (profileId: string) => Promise<void>;
  unloadActive: () => Promise<void>;
}

export function useModelsManager(): UseModelsManagerResult {
  const catalog = useModelCatalog();
  const lifecycle = useModelLifecycle();

  const [builds, setBuilds] = useState<EngineBuild[]>([]);
  const [profiles, setProfiles] = useState<ModelProfile[]>([]);
  const [status, setStatus] = useState<ActiveModelStatus>({ state: 'unloaded', generation: 0 });
  const [logs, setLogs] = useState<ModelLogEntry[]>([]);
  const [scanResult, setScanResult] = useState<ModelScanResult | null>(null);
  const [defaultSearchDirs, setDefaultSearchDirs] = useState<string[]>([]);
  const [runtimeTypes, setRuntimeTypes] = useState<string[]>(['llama-cpp', 'basalt']);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextBuilds, nextProfiles, statusPayload, hints] = await Promise.all([
        catalog.listBuilds(),
        catalog.listProfiles(),
        lifecycle.getStatus(),
        catalog
          .getHints()
          .catch(() => ({ defaultSearchDirs: [], runtimeTypes: ['llama-cpp', 'basalt'] })),
      ]);
      setBuilds(nextBuilds);
      setProfiles(nextProfiles);
      setStatus(statusPayload.status);
      setLogs(statusPayload.logs);
      setDefaultSearchDirs(hints.defaultSearchDirs);
      if (hints.runtimeTypes.length > 0) {
        setRuntimeTypes(hints.runtimeTypes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load model registry.');
    } finally {
      setLoading(false);
    }
  }, [catalog, lifecycle]);

  useEffect(() => {
    void refresh();
    const unsubStatus = lifecycle.subscribeStatus((next) => setStatus(next));
    const unsubLogs = lifecycle.subscribeLogs((entry) => {
      setLogs((prev) => {
        const updated = [...prev, entry];
        return updated.length > 200 ? updated.slice(updated.length - 200) : updated;
      });
    });
    return () => {
      unsubStatus();
      unsubLogs();
    };
  }, [refresh, lifecycle]);

  const runAction = useCallback(async <T,>(actionKey: string, task: () => Promise<T>): Promise<T> => {
    setBusyAction(actionKey);
    setError(null);
    try {
      return await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }, []);

  const createBuild = useCallback(
    (input: EngineBuildCreate) =>
      runAction('build:create', async () => {
        const created = await catalog.createBuild(input);
        setBuilds((prev) => [...prev, created]);
        return created;
      }),
    [catalog, runAction],
  );

  const updateBuild = useCallback(
    (id: string, patch: EngineBuildUpdate) =>
      runAction(`build:${id}`, async () => {
        const updated = await catalog.updateBuild(id, patch);
        setBuilds((prev) => prev.map((b) => (b.id === id ? updated : b)));
      }),
    [catalog, runAction],
  );

  const deleteBuild = useCallback(
    (id: string) =>
      runAction(`build:del:${id}`, async () => {
        await catalog.deleteBuild(id);
        setBuilds((prev) => prev.filter((b) => b.id !== id));
      }),
    [catalog, runAction],
  );

  const createProfile = useCallback(
    (input: ModelProfileCreate) =>
      runAction('profile:create', async () => {
        const created = await catalog.createProfile(input);
        setProfiles((prev) => [...prev, created]);
        return created;
      }),
    [catalog, runAction],
  );

  const updateProfile = useCallback(
    (id: string, patch: ModelProfileUpdate) =>
      runAction(`profile:${id}`, async () => {
        const updated = await catalog.updateProfile(id, patch);
        setProfiles((prev) => prev.map((p) => (p.id === id ? updated : p)));
      }),
    [catalog, runAction],
  );

  const duplicateProfile = useCallback(
    (id: string, name?: string) =>
      runAction(`profile:dup:${id}`, async () => {
        const copy = await catalog.duplicateProfile(id, name);
        setProfiles((prev) => [...prev, copy]);
      }),
    [catalog, runAction],
  );

  const deleteProfile = useCallback(
    (id: string) =>
      runAction(`profile:del:${id}`, async () => {
        await catalog.deleteProfile(id);
        setProfiles((prev) => prev.filter((p) => p.id !== id));
      }),
    [catalog, runAction],
  );

  const scanDirectory = useCallback(
    (directory: string) =>
      runAction('scan', async () => {
        const res = await catalog.scanDirectory(directory);
        setScanResult(res);
      }),
    [catalog, runAction],
  );

  const inspectBasaltConfig = useCallback(
    (configPath: string) => catalog.inspectBasaltConfig(configPath),
    [catalog],
  );

  const loadProfile = useCallback(
    (profileId: string) =>
      runAction(`load:${profileId}`, async () => {
        setLogs([]);
        const next = await lifecycle.loadProfile(profileId);
        setStatus(next);
      }),
    [lifecycle, runAction],
  );

  const unloadActive = useCallback(
    () =>
      runAction('unload', async () => {
        const next = await lifecycle.unloadActive();
        setStatus(next);
      }),
    [lifecycle, runAction],
  );

  return {
    builds,
    profiles,
    status,
    logs,
    scanResult,
    defaultSearchDirs,
    runtimeTypes,
    loading,
    busyAction,
    error,
    refresh,
    createBuild,
    updateBuild,
    deleteBuild,
    createProfile,
    updateProfile,
    duplicateProfile,
    deleteProfile,
    scanDirectory,
    inspectBasaltConfig,
    loadProfile,
    unloadActive,
  };
}

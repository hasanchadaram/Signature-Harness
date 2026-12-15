import {
  Copy,
  ExternalLink,
  FolderSearch,
  Layers,
  LoaderCircle,
  Pencil,
  Play,
  Plus,
  Power,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { isBasaltLaunchConfig } from '@/core/domain/models';
import type { ModelProfile, ScannedBasaltArtifact, ScannedGguf } from '@/core/domain/models';
import { useModelsManager } from '@/features/models/hooks/useModelsManager';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { BuildManagerCard } from './BuildManagerCard';
import { ProfileFormModal } from './ProfileFormModal';
import { RuntimeLogWell } from './RuntimeLogWell';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MiB`;
  return `${bytes} B`;
}

export function ModelsWorkspace() {
  const {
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
    createBuild,
    deleteBuild,
    createProfile,
    updateProfile,
    duplicateProfile,
    deleteProfile,
    scanDirectory,
    inspectBasaltConfig,
    loadProfile,
    unloadActive,
  } = useModelsManager();

  const [scanDir, setScanDir] = useState('');
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ModelProfile | null>(null);
  const [prefillGguf, setPrefillGguf] = useState<ScannedGguf | null>(null);
  const [prefillBasalt, setPrefillBasalt] = useState<ScannedBasaltArtifact | null>(null);

  useEffect(() => {
    if (!scanDir && defaultSearchDirs.length > 0) {
      setScanDir(defaultSearchDirs[0]);
    }
  }, [defaultSearchDirs, scanDir]);

  function openNewProfile(gguf?: ScannedGguf) {
    setEditingProfile(null);
    setPrefillGguf(gguf ?? null);
    setPrefillBasalt(null);
    setProfileModalOpen(true);
  }

  function openNewBasaltProfile(artifact: ScannedBasaltArtifact) {
    setEditingProfile(null);
    setPrefillGguf(null);
    setPrefillBasalt(artifact);
    setProfileModalOpen(true);
  }

  function openEditProfile(profile: ModelProfile) {
    setEditingProfile(profile);
    setPrefillGguf(null);
    setPrefillBasalt(null);
    setProfileModalOpen(true);
  }

  async function handleScan(event: FormEvent) {
    event.preventDefault();
    if (!scanDir.trim()) return;
    await scanDirectory(scanDir.trim());
  }

  const buildMap = new Map(builds.map((b) => [b.id, b]));
  const hasLlamaBuild = builds.some((b) => b.runtimeType === 'llama-cpp');
  const hasBasaltBuild = builds.some((b) => b.runtimeType === 'basalt');
  const isBusy = busyAction !== null || status.state === 'loading' || status.state === 'unloading';

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-5">
      <div className="mx-auto max-w-5xl space-y-5 pb-10">
        {/* Active Model Banner */}
        <section className="rounded-2xl border border-border-default bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                  Active Local Model
                </span>
                {status.runtimeType && <Badge tone="neutral">{status.runtimeType}</Badge>}
                <Badge
                  tone={
                    status.state === 'loaded'
                      ? 'ok'
                      : status.state === 'loading' || status.state === 'unloading'
                        ? 'stream'
                        : status.state === 'error'
                          ? 'danger'
                          : 'warn'
                  }
                  dot
                  pulse={status.state === 'loading' || status.state === 'unloading'}
                >
                  {status.state}
                </Badge>
              </div>
              <h2 className="mt-1 text-base font-semibold text-ink-primary">
                {status.profileName ?? 'No model loaded'}
              </h2>
              {status.state === 'loaded' && (
                <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-secondary">
                  {status.buildName} · {status.baseUrl}
                  {status.apiModelId && status.apiModelId !== status.profileId
                    ? ` · model ${status.apiModelId}`
                    : ''}
                  {' · '}ctx {status.contextWindow?.toLocaleString()} · pid {status.pid}
                </p>
              )}
              {status.error && (
                <p className="mt-1 text-xs text-danger">{status.error}</p>
              )}
            </div>

            {status.state === 'loaded' || status.state === 'loading' ? (
              <div className="flex items-center gap-2">
                {status.state === 'loaded' && status.consoleUrl && (
                  <a
                    href={status.consoleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border-default bg-well px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-accent-border hover:text-accent transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Console
                  </a>
                )}
                <Button
                  variant="danger"
                  disabled={busyAction === 'unload'}
                  onClick={() => void unloadActive()}
                >
                  <Power className="h-4 w-4" />
                  Unload
                </Button>
              </div>
            ) : null}
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-danger/30 bg-danger-tint px-4 py-2.5 text-xs text-danger"
          >
            {error}
          </div>
        )}

        {/* Directory Scanner */}
        <section className="rounded-2xl border border-border-default bg-surface p-4 sm:p-5">
          <form onSubmit={(e) => void handleScan(e)} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                aria-label="Folder to scan for builds and GGUFs"
                value={scanDir}
                onChange={(e) => setScanDir(e.target.value)}
                placeholder="C:\AI\llama-cuda or C:\AI\models"
                className="w-full min-h-10 rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
              />
            </div>
            <Button type="submit" variant="secondary" disabled={!scanDir.trim() || busyAction === 'scan'}>
              {busyAction === 'scan' ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <FolderSearch className="h-4 w-4 text-accent" />
              )}
              Scan Folder
            </Button>
          </form>

          {defaultSearchDirs.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {defaultSearchDirs.map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => {
                    setScanDir(dir);
                    void scanDirectory(dir);
                  }}
                  className="rounded-lg border border-border-subtle bg-well px-2.5 py-1 font-mono text-[11px] text-ink-secondary hover:border-accent-border hover:text-ink-primary transition-colors cursor-pointer"
                >
                  {dir}
                </button>
              ))}
            </div>
          )}

          {scanResult && scanResult.ggufs.length > 0 && (
            <div className="mt-4 pt-3 border-t border-border-subtle">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted mb-2">
                Found GGUFs in {scanResult.directory}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {scanResult.ggufs
                  .filter((g) => g.kind === 'model')
                  .map((gguf) => (
                    <div
                      key={gguf.path}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-well/70 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-ink-primary">{gguf.name}</p>
                        <p className="font-mono text-[10px] tabular-nums text-ink-muted">
                          {formatBytes(gguf.totalBytes)}
                          {gguf.shardCount > 1 ? ` · ${gguf.shardCount} shards` : ''}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!hasLlamaBuild}
                        onClick={() => openNewProfile(gguf)}
                      >
                        <Plus className="h-3.5 w-3.5 text-accent" />
                        Profile
                      </Button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {scanResult && (scanResult.basaltArtifacts?.length ?? 0) > 0 && (
            <div className="mt-4 pt-3 border-t border-border-subtle">
              <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted mb-2">
                Found Basalt Models &amp; Configs in {scanResult.directory}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {scanResult.basaltArtifacts.map((artifact) => (
                  <div
                    key={artifact.path}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-well/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs font-medium text-ink-primary">
                          {artifact.name}
                        </p>
                        <Badge tone="neutral">{artifact.kind}</Badge>
                      </div>
                      <p className="truncate font-mono text-[10px] tabular-nums text-ink-muted">
                        {formatBytes(artifact.totalBytes)} · {artifact.path}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!hasBasaltBuild}
                      onClick={() => openNewBasaltProfile(artifact)}
                    >
                      <Plus className="h-3.5 w-3.5 text-accent" />
                      Profile
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Model Profiles */}
        <section className="rounded-2xl border border-border-default bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink-primary">Model Profiles</h2>
              <Badge tone="neutral">{profiles.length}</Badge>
            </div>
            <Button
              size="sm"
              variant="primary"
              disabled={builds.length === 0}
              onClick={() => openNewProfile()}
            >
              <Plus className="h-3.5 w-3.5" />
              New Profile
            </Button>
          </div>

          {loading && profiles.length === 0 ? (
            <p className="py-8 text-center text-xs text-ink-muted">Loading profiles...</p>
          ) : profiles.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={<Layers className="h-5 w-5" />}
                title="No model profiles yet"
                description={
                  builds.length === 0
                    ? 'Register a llama.cpp or Basalt build below first, then create launch profiles for your models.'
                    : 'Create a launch profile pairing a GGUF, .basalt pack, or basalt_config.json with an engine build.'
                }
                action={
                  builds.length > 0 ? (
                    <Button variant="primary" onClick={() => openNewProfile()}>
                      <Plus className="h-4 w-4" />
                      Create First Profile
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
              {profiles.map((profile) => {
                const build = buildMap.get(profile.buildId);
                const isLoaded = status.state === 'loaded' && status.profileId === profile.id;
                const isLoadingThis = status.state === 'loading' && status.profileId === profile.id;

                return (
                  <article
                    key={profile.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-border-subtle bg-well/60 p-3.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-ink-primary">
                            {profile.name}
                          </h3>
                          <p className="mt-0.5 text-xs text-ink-secondary">
                            {build?.name ?? 'Unknown build'}
                          </p>
                        </div>
                        {isLoaded && (
                          <Badge tone="ok" dot>
                            Loaded
                          </Badge>
                        )}
                        {isLoadingThis && (
                          <Badge tone="stream" dot pulse>
                            Loading
                          </Badge>
                        )}
                      </div>

                      <p className="mt-2 truncate font-mono text-[11px] text-ink-muted">
                        {isBasaltLaunchConfig(profile.config)
                          ? profile.config.launchMode === 'config'
                            ? profile.config.configPath ?? profile.ggufPath
                            : profile.config.modelPath ?? profile.ggufPath
                          : profile.ggufPath}
                      </p>

                      {isBasaltLaunchConfig(profile.config) ? (
                        <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px] tabular-nums">
                          <Badge tone="neutral">basalt</Badge>
                          <Badge tone="neutral">{profile.config.launchMode}</Badge>
                          <Badge tone="neutral">
                            ctx {profile.config.contextWindow.toLocaleString()}
                          </Badge>
                          {profile.config.kv && <Badge tone="neutral">kv {profile.config.kv}</Badge>}
                          {profile.config.gpu && <Badge tone="neutral">gpu {profile.config.gpu}</Badge>}
                          {profile.config.alias && (
                            <Badge tone="neutral">alias {profile.config.alias}</Badge>
                          )}
                          {profile.config.vision && profile.config.vision !== 'off' && (
                            <Badge tone="accent">vision {profile.config.vision}</Badge>
                          )}
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px] tabular-nums">
                          <Badge tone="neutral">
                            ctx {profile.config.contextWindow.toLocaleString()}
                          </Badge>
                          <Badge tone="neutral">
                            kv {profile.config.cacheTypeK}/{profile.config.cacheTypeV}
                          </Badge>
                          <Badge tone="neutral">
                            ngl {profile.config.gpuLayers < 0 ? 'all' : profile.config.gpuLayers}
                          </Badge>
                          {profile.mmprojPath && <Badge tone="accent">vision</Badge>}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-subtle">
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Edit profile ${profile.name}`}
                          onClick={() => openEditProfile(profile)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Duplicate profile ${profile.name}`}
                          disabled={busyAction !== null}
                          onClick={() => void duplicateProfile(profile.id)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete profile ${profile.name}`}
                          disabled={isLoaded || isLoadingThis || busyAction !== null}
                          onClick={() => void deleteProfile(profile.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger" />
                        </Button>
                      </div>

                      {isLoaded ? (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busyAction === 'unload'}
                          onClick={() => void unloadActive()}
                        >
                          <Power className="h-3.5 w-3.5" />
                          Unload
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={isBusy}
                          onClick={() => void loadProfile(profile.id)}
                        >
                          {isLoadingThis ? (
                            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          Load
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <BuildManagerCard
          builds={builds}
          scannedBuilds={scanResult?.builds ?? []}
          runtimeTypes={runtimeTypes}
          busyAction={busyAction}
          activeBuildId={status.state === 'loaded' ? status.buildId : undefined}
          onCreateBuild={createBuild}
          onDeleteBuild={deleteBuild}
        />

        <RuntimeLogWell logs={logs} />
      </div>

      <ProfileFormModal
        open={profileModalOpen}
        editing={editingProfile}
        initialGguf={prefillGguf}
        initialBasaltArtifact={prefillBasalt}
        builds={builds}
        scannedGgufs={scanResult?.ggufs ?? []}
        scannedBasaltArtifacts={scanResult?.basaltArtifacts ?? []}
        busy={busyAction !== null}
        onClose={() => setProfileModalOpen(false)}
        onCreate={createProfile}
        onUpdate={updateProfile}
        onInspectBasaltConfig={inspectBasaltConfig}
      />
    </div>
  );
}

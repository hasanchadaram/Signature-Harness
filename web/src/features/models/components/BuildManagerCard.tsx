import { Plus, Trash2, Wrench } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { EngineBuild, EngineBuildCreate, ScannedBuild } from '@/core/domain/models';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';

export interface BuildManagerCardProps {
  builds: EngineBuild[];
  scannedBuilds: ScannedBuild[];
  runtimeTypes: string[];
  busyAction: string | null;
  activeBuildId?: string;
  onCreateBuild: (input: EngineBuildCreate) => Promise<EngineBuild>;
  onDeleteBuild: (id: string) => Promise<void>;
}

function formatRuntimeLabel(runtimeType: string): string {
  if (runtimeType === 'llama-cpp') return 'llama.cpp';
  if (runtimeType === 'basalt') return 'Basalt';
  return runtimeType;
}

export function BuildManagerCard({
  builds,
  scannedBuilds,
  runtimeTypes,
  busyAction,
  activeBuildId,
  onCreateBuild,
  onDeleteBuild,
}: BuildManagerCardProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [runtimeType, setRuntimeType] = useState<string>(runtimeTypes[0] ?? 'llama-cpp');
  const [executablePath, setExecutablePath] = useState('');
  const [notes, setNotes] = useState('');

  const availableRuntimes = runtimeTypes.length > 0 ? runtimeTypes : ['llama-cpp', 'basalt'];

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !executablePath.trim()) return;
    await onCreateBuild({
      name: name.trim(),
      runtimeType,
      executablePath: executablePath.trim(),
      notes: notes.trim() || undefined,
    });
    setName('');
    setExecutablePath('');
    setNotes('');
    setModalOpen(false);
  }

  async function registerScanned(scanned: ScannedBuild) {
    await onCreateBuild({
      name: scanned.name,
      runtimeType: scanned.runtimeType || 'llama-cpp',
      executablePath: scanned.executablePath,
    });
  }

  return (
    <section className="rounded-2xl border border-border-default bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <Wrench className="h-4 w-4 text-accent" />
          <h2 className="text-sm font-semibold text-ink-primary">Engine Builds</h2>
          <Badge tone="neutral">{builds.length}</Badge>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setRuntimeType(availableRuntimes[0] ?? 'llama-cpp');
            setModalOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Add Build
        </Button>
      </div>

      {scannedBuilds.some((b) => !b.alreadyRegistered) && (
        <div className="mt-3 rounded-xl border border-accent-border bg-accent-tint/50 p-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-accent">
            Discovered builds ready to register
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {scannedBuilds
              .filter((b) => !b.alreadyRegistered)
              .map((scanned) => (
                <Button
                  key={scanned.executablePath}
                  size="sm"
                  variant="secondary"
                  disabled={busyAction !== null}
                  onClick={() => void registerScanned(scanned)}
                >
                  <Plus className="h-3.5 w-3.5 text-accent" />
                  <span>{scanned.name}</span>
                  <Badge tone="neutral">{scanned.runtimeType}</Badge>
                </Button>
              ))}
          </div>
        </div>
      )}

      {builds.length === 0 ? (
        <p className="mt-3 text-xs text-ink-secondary">
          No engine builds registered yet. Scan a folder above or click Add Build to point at{' '}
          <code className="font-mono text-ink-primary">llama-server.exe</code> or{' '}
          <code className="font-mono text-ink-primary">basalt.exe</code>.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {builds.map((build) => {
            const isActive = build.id === activeBuildId;
            return (
              <li
                key={build.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-well/60 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-xs font-semibold text-ink-primary break-words">{build.name}</span>
                    <Badge tone="neutral">{build.runtimeType}</Badge>
                    {isActive && (
                      <Badge tone="ok" dot>
                        Active
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-ink-secondary">
                    {build.executablePath}
                  </p>
                  {build.detectedVersion && (
                    <p className="mt-0.5 truncate font-mono text-[10px] text-ink-muted">
                      {build.detectedVersion}
                    </p>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={isActive || busyAction !== null}
                  aria-label={`Delete build ${build.name}`}
                  onClick={() => void onDeleteBuild(build.id)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-danger" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={modalOpen}
        title="Register Engine Build"
        description="Point to a compiled llama-server.exe or basalt.exe binary."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="build-runtime">
              Runtime Engine
            </label>
            <select
              id="build-runtime"
              value={runtimeType}
              onChange={(e) => setRuntimeType(e.target.value)}
              className="w-full rounded-xl border border-border-default bg-well px-3 py-2 text-xs text-ink-primary outline-none focus:border-accent-border"
            >
              {availableRuntimes.map((rt) => (
                <option key={rt} value={rt}>
                  {formatRuntimeLabel(rt)} ({rt})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="build-name">
              Build Name
            </label>
            <input
              id="build-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                runtimeType === 'basalt' ? 'e.g. basalt-v0.7.3' : 'e.g. llama-b12627-cuda13.5'
              }
              className="w-full rounded-xl border border-border-default bg-well px-3 py-2 text-xs text-ink-primary outline-none focus:border-accent-border"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="build-exe">
              {runtimeType === 'basalt' ? 'basalt.exe Path' : 'llama-server Executable Path'}
            </label>
            <input
              id="build-exe"
              type="text"
              required
              value={executablePath}
              onChange={(e) => setExecutablePath(e.target.value)}
              placeholder={
                runtimeType === 'basalt'
                  ? 'C:\\AI\\basalt\\bin\\basalt.exe'
                  : 'C:\\AI\\llama-cuda\\llama-b12627-bin-win-cuda-13.5-x64\\llama-server.exe'
              }
              className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="build-notes">
              Notes (optional)
            </label>
            <input
              id="build-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={runtimeType === 'basalt' ? 'Blackwell local build' : 'CUDA 13.5 release'}
              className="w-full rounded-xl border border-border-default bg-well px-3 py-2 text-xs text-ink-primary outline-none focus:border-accent-border"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busyAction !== null}>
              Save Build
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}

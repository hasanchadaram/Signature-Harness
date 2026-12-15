import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { isBasaltLaunchConfig } from '@/core/domain/models';
import type {
  BasaltConfigInspection,
  BasaltLaunchConfig,
  EngineBuild,
  LlamaLaunchConfig,
  ModelLaunchConfig,
  ModelProfile,
  ModelProfileCreate,
  ModelProfileUpdate,
  ScannedBasaltArtifact,
  ScannedGguf,
} from '@/core/domain/models';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { BasaltProfileFields, type BasaltFormState } from './BasaltProfileFields';
import { LlamaProfileFields, type LlamaFormState } from './LlamaProfileFields';

export interface ProfileFormModalProps {
  open: boolean;
  editing: ModelProfile | null;
  initialGguf?: ScannedGguf | null;
  initialBasaltArtifact?: ScannedBasaltArtifact | null;
  builds: EngineBuild[];
  scannedGgufs: ScannedGguf[];
  scannedBasaltArtifacts: ScannedBasaltArtifact[];
  busy: boolean;
  onClose: () => void;
  onCreate: (input: ModelProfileCreate) => Promise<ModelProfile>;
  onUpdate: (id: string, patch: ModelProfileUpdate) => Promise<void>;
  onInspectBasaltConfig: (configPath: string) => Promise<BasaltConfigInspection>;
}

const DEFAULT_LLAMA_FORM: LlamaFormState = {
  ggufPath: '',
  mmprojPath: '',
  contextWindow: 65536,
  maxTokens: 16384,
  gpuLayers: -1,
  flashAttn: true,
  reasoning: true,
  cacheTypeK: 'q8_0',
  cacheTypeV: 'q8_0',
  parallelSlots: 1,
  portMode: 'auto',
  fixedPort: 8081,
  extraArgsText: '',
};

const DEFAULT_BASALT_RAM_RESERVE_MIB = 2048;

const DEFAULT_BASALT_FORM: BasaltFormState = {
  launchMode: 'model',
  modelPath: '',
  configPath: '',
  alias: '',
  contextWindow: 128768,
  maxTokens: 16384,
  reasoning: true,
  kv: 'int8',
  gpu: '0',
  vision: 'dynamic',
  maxRunning: '',
  vramReserveMib: '',
  ramReserveMib: String(DEFAULT_BASALT_RAM_RESERVE_MIB),
  reasoningEffort: '',
  openBrowser: false,
  portMode: 'auto',
  fixedPort: 8080,
  extraArgsText: '',
};

export function ProfileFormModal({
  open,
  editing,
  initialGguf,
  initialBasaltArtifact,
  builds,
  scannedGgufs,
  scannedBasaltArtifacts,
  busy,
  onClose,
  onCreate,
  onUpdate,
  onInspectBasaltConfig,
}: ProfileFormModalProps) {
  const [name, setName] = useState('');
  const [buildId, setBuildId] = useState('');
  const [llamaForm, setLlamaForm] = useState<LlamaFormState>(DEFAULT_LLAMA_FORM);
  const [basaltForm, setBasaltForm] = useState<BasaltFormState>(DEFAULT_BASALT_FORM);

  useEffect(() => {
    if (!open) return;

    if (editing) {
      setName(editing.name);
      setBuildId(editing.buildId);
      if (isBasaltLaunchConfig(editing.config)) {
        const cfg = editing.config;
        setBasaltForm({
          launchMode: cfg.launchMode,
          modelPath: cfg.modelPath ?? (cfg.launchMode === 'model' ? editing.ggufPath : ''),
          configPath: cfg.configPath ?? (cfg.launchMode === 'config' ? editing.ggufPath : ''),
          alias: cfg.alias ?? '',
          contextWindow: cfg.contextWindow,
          maxTokens: cfg.maxTokens,
          reasoning: cfg.reasoning,
          kv: cfg.kv ?? '',
          gpu: cfg.gpu ?? '',
          vision: cfg.vision ?? '',
          maxRunning: cfg.maxRunning !== undefined ? String(cfg.maxRunning) : '',
          vramReserveMib: cfg.vramReserveMib !== undefined ? String(cfg.vramReserveMib) : '',
          ramReserveMib:
            cfg.ramReserveMib !== undefined
              ? String(cfg.ramReserveMib)
              : cfg.launchMode === 'model'
                ? String(DEFAULT_BASALT_RAM_RESERVE_MIB)
                : '',
          reasoningEffort: cfg.reasoningEffort ?? '',
          openBrowser: Boolean(cfg.openBrowser),
          portMode: cfg.portMode,
          fixedPort: cfg.fixedPort ?? 8080,
          extraArgsText: cfg.extraArgs.join(' '),
        });
        setLlamaForm(DEFAULT_LLAMA_FORM);
      } else {
        const cfg = editing.config;
        setLlamaForm({
          ggufPath: editing.ggufPath,
          mmprojPath: editing.mmprojPath ?? '',
          contextWindow: cfg.contextWindow,
          maxTokens: cfg.maxTokens,
          gpuLayers: cfg.gpuLayers,
          flashAttn: cfg.flashAttn,
          reasoning: cfg.reasoning,
          cacheTypeK: cfg.cacheTypeK,
          cacheTypeV: cfg.cacheTypeV,
          parallelSlots: cfg.parallelSlots,
          portMode: cfg.portMode,
          fixedPort: cfg.fixedPort ?? 8081,
          extraArgsText: cfg.extraArgs.join(' '),
        });
        setBasaltForm(DEFAULT_BASALT_FORM);
      }
      return;
    }

    if (initialBasaltArtifact) {
      const basaltBuild = builds.find((b) => b.runtimeType === 'basalt') ?? builds[0];
      setName(initialBasaltArtifact.name);
      setBuildId(basaltBuild?.id ?? '');
      setLlamaForm(DEFAULT_LLAMA_FORM);
      setBasaltForm({
        ...DEFAULT_BASALT_FORM,
        launchMode: initialBasaltArtifact.kind === 'config' ? 'config' : 'model',
        modelPath: initialBasaltArtifact.kind === 'model' ? initialBasaltArtifact.path : '',
        configPath: initialBasaltArtifact.kind === 'config' ? initialBasaltArtifact.path : '',
      });
      return;
    }

    if (initialGguf) {
      const llamaBuild = builds.find((b) => b.runtimeType === 'llama-cpp') ?? builds[0];
      setName(initialGguf.name);
      setBuildId(llamaBuild?.id ?? '');
      setLlamaForm({ ...DEFAULT_LLAMA_FORM, ggufPath: initialGguf.path });
      setBasaltForm(DEFAULT_BASALT_FORM);
      return;
    }

    setName('');
    setBuildId(builds[0]?.id ?? '');
    setLlamaForm(DEFAULT_LLAMA_FORM);
    setBasaltForm(DEFAULT_BASALT_FORM);
  }, [open, editing, initialGguf, initialBasaltArtifact, builds]);

  const selectedBuild = builds.find((b) => b.id === buildId) ?? builds[0];
  const activeRuntimeType = editing
    ? isBasaltLaunchConfig(editing.config)
      ? 'basalt'
      : 'llama-cpp'
    : selectedBuild?.runtimeType ?? 'llama-cpp';

  const selectableBuilds = editing
    ? builds.filter((b) => b.runtimeType === activeRuntimeType)
    : builds;

  const isBasalt = activeRuntimeType === 'basalt';

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();

    if (isBasalt) {
      const extraArgs = basaltForm.extraArgsText
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const maxRunningNum = basaltForm.maxRunning.trim()
        ? Number(basaltForm.maxRunning.trim())
        : undefined;
      const vramReserveNum = basaltForm.vramReserveMib.trim()
        ? Number(basaltForm.vramReserveMib.trim())
        : undefined;
      const ramReserveNum = basaltForm.ramReserveMib.trim()
        ? Number(basaltForm.ramReserveMib.trim())
        : DEFAULT_BASALT_RAM_RESERVE_MIB;

      const config: BasaltLaunchConfig = {
        runtimeType: 'basalt',
        launchMode: basaltForm.launchMode,
        ...(basaltForm.launchMode === 'model'
          ? { modelPath: basaltForm.modelPath.trim() }
          : { configPath: basaltForm.configPath.trim() }),
        ...(basaltForm.alias.trim() ? { alias: basaltForm.alias.trim() } : {}),
        contextWindow: Number(basaltForm.contextWindow),
        maxTokens: Number(basaltForm.maxTokens),
        reasoning: basaltForm.reasoning,
        ...(basaltForm.launchMode === 'model' && basaltForm.kv ? { kv: basaltForm.kv } : {}),
        ...(basaltForm.launchMode === 'model' && basaltForm.gpu.trim()
          ? { gpu: basaltForm.gpu.trim() }
          : {}),
        ...(basaltForm.launchMode === 'model' && basaltForm.vision.trim()
          ? { vision: basaltForm.vision.trim() }
          : {}),
        ...(basaltForm.launchMode === 'model' && maxRunningNum !== undefined
          ? { maxRunning: maxRunningNum }
          : {}),
        ...(basaltForm.launchMode === 'model' && vramReserveNum !== undefined
          ? { vramReserveMib: vramReserveNum }
          : {}),
        ...(basaltForm.launchMode === 'model' ? { ramReserveMib: ramReserveNum } : {}),
        ...(basaltForm.launchMode === 'model' && basaltForm.reasoningEffort
          ? { reasoningEffort: basaltForm.reasoningEffort }
          : {}),
        ...(basaltForm.openBrowser ? { openBrowser: true } : {}),
        portMode: basaltForm.portMode,
        ...(basaltForm.portMode === 'fixed' ? { fixedPort: Number(basaltForm.fixedPort) } : {}),
        extraArgs,
      };
      const primaryPath =
        basaltForm.launchMode === 'config'
          ? basaltForm.configPath.trim()
          : basaltForm.modelPath.trim();

      if (editing) {
        await onUpdate(editing.id, {
          name: name.trim(),
          buildId,
          ggufPath: primaryPath,
          mmprojPath: null,
          config,
        });
      } else {
        await onCreate({
          name: name.trim(),
          buildId,
          ggufPath: primaryPath,
          config,
        });
      }
      onClose();
      return;
    }

    const extraArgs = llamaForm.extraArgsText
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const config: ModelLaunchConfig = {
      runtimeType: 'llama-cpp',
      contextWindow: Number(llamaForm.contextWindow),
      maxTokens: Number(llamaForm.maxTokens),
      reasoning: llamaForm.reasoning,
      gpuLayers: Number(llamaForm.gpuLayers),
      flashAttn: llamaForm.flashAttn,
      cacheTypeK: llamaForm.cacheTypeK,
      cacheTypeV: llamaForm.cacheTypeV,
      parallelSlots: Number(llamaForm.parallelSlots),
      portMode: llamaForm.portMode,
      ...(llamaForm.portMode === 'fixed' ? { fixedPort: Number(llamaForm.fixedPort) } : {}),
      extraArgs,
    } satisfies LlamaLaunchConfig;

    if (editing) {
      await onUpdate(editing.id, {
        name: name.trim(),
        buildId,
        ggufPath: llamaForm.ggufPath.trim(),
        mmprojPath: llamaForm.mmprojPath.trim() ? llamaForm.mmprojPath.trim() : null,
        config,
      });
    } else {
      await onCreate({
        name: name.trim(),
        buildId,
        ggufPath: llamaForm.ggufPath.trim(),
        ...(llamaForm.mmprojPath.trim() ? { mmprojPath: llamaForm.mmprojPath.trim() } : {}),
        config,
      });
    }
    onClose();
  }

  return (
    <Modal
      open={open}
      title={editing ? `Edit Profile · ${editing.name}` : 'Create Model Profile'}
      description={
        isBasalt
          ? 'Configure a Basalt .basalt pack or basalt_config.json profile.'
          : 'Pair a GGUF checkpoint with a llama.cpp build and exact launch flags.'
      }
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-name">
              Profile Name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isBasalt ? 'e.g. Qwen4-35B · Basalt' : 'e.g. Qwen3.8-27B · 64k MTP'}
              className="w-full rounded-xl border border-border-default bg-well px-3 py-2 text-xs text-ink-primary outline-none focus:border-accent-border"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-build">
              Engine Build
            </label>
            <select
              id="prof-build"
              required
              value={buildId}
              onChange={(e) => setBuildId(e.target.value)}
              className="w-full rounded-xl border border-border-default bg-well px-3 py-2 text-xs text-ink-primary outline-none focus:border-accent-border"
            >
              {selectableBuilds.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.runtimeType})
                </option>
              ))}
            </select>
          </div>
        </div>

        {isBasalt ? (
          <BasaltProfileFields
            key={`${open ? 'open' : 'closed'}:${editing?.id ?? initialBasaltArtifact?.path ?? 'new'}`}
            value={basaltForm}
            scannedBasaltArtifacts={scannedBasaltArtifacts}
            onChange={(patch) => setBasaltForm((prev) => ({ ...prev, ...patch }))}
            onAutoName={(suggested) => {
              if (!name.trim()) setName(suggested);
            }}
            onInspectConfig={onInspectBasaltConfig}
          />
        ) : (
          <LlamaProfileFields
            value={llamaForm}
            scannedGgufs={scannedGgufs}
            onChange={(patch) => setLlamaForm((prev) => ({ ...prev, ...patch }))}
            onAutoName={(suggested) => {
              if (!name.trim()) setName(suggested);
            }}
          />
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border-subtle">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !buildId}>
            {editing ? 'Save Profile' : 'Create Profile'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

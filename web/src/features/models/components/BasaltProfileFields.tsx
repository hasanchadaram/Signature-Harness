import { FileCode2, LoaderCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import type {
  BasaltConfigInspection,
  BasaltConfigModelSummary,
  BasaltKvType,
  BasaltLaunchMode,
  BasaltReasoningEffort,
  PortMode,
  ScannedBasaltArtifact,
} from '@/core/domain/models';
import { Button } from '@/shared/ui/Button';

const BASALT_KV_OPTIONS: BasaltKvType[] = ['fp16', 'int8', 'nvfp4', 'k8v4', 'k8v5', 'fp8', 'f32'];
const BASALT_VISION_OPTIONS = ['off', 'dynamic', 'cpu', '0', '1'];
const BASALT_EFFORT_OPTIONS: BasaltReasoningEffort[] = [
  'none',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

export interface BasaltFormState {
  launchMode: BasaltLaunchMode;
  modelPath: string;
  configPath: string;
  alias: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  kv: BasaltKvType | '';
  gpu: string;
  vision: string;
  maxRunning: string;
  vramReserveMib: string;
  ramReserveMib: string;
  reasoningEffort: BasaltReasoningEffort | '';
  openBrowser: boolean;
  portMode: PortMode;
  fixedPort: number;
  extraArgsText: string;
}

export interface BasaltProfileFieldsProps {
  value: BasaltFormState;
  scannedBasaltArtifacts: ScannedBasaltArtifact[];
  onChange: (patch: Partial<BasaltFormState>) => void;
  onAutoName?: (suggestedName: string) => void;
  onInspectConfig: (configPath: string) => Promise<BasaltConfigInspection>;
}

function applyModelSummaryToPatch(
  summary: BasaltConfigModelSummary,
  inspection: BasaltConfigInspection,
  mode: BasaltLaunchMode,
): Partial<BasaltFormState> {
  const patch: Partial<BasaltFormState> = {
    alias: summary.alias,
    ...(mode === 'model' ? { modelPath: summary.modelPath } : {}),
    ...(summary.contextWindow !== undefined ? { contextWindow: summary.contextWindow } : {}),
    ...(summary.kv && BASALT_KV_OPTIONS.includes(summary.kv as BasaltKvType)
      ? { kv: summary.kv as BasaltKvType }
      : {}),
    ...(summary.gpu !== undefined ? { gpu: summary.gpu } : {}),
    ...(summary.vision !== undefined ? { vision: summary.vision } : {}),
    ...(summary.maxRunning !== undefined ? { maxRunning: String(summary.maxRunning) } : {}),
    ...(summary.vramReserveMib !== undefined
      ? { vramReserveMib: String(summary.vramReserveMib) }
      : {}),
    ...(summary.ramReserveMib !== undefined
      ? { ramReserveMib: String(summary.ramReserveMib) }
      : mode === 'model'
        ? { ramReserveMib: '2048' }
        : {}),
    ...(summary.reasoningEffort &&
    BASALT_EFFORT_OPTIONS.includes(summary.reasoningEffort as BasaltReasoningEffort)
      ? { reasoningEffort: summary.reasoningEffort as BasaltReasoningEffort }
      : {}),
    ...(inspection.openBrowser !== undefined ? { openBrowser: inspection.openBrowser } : {}),
    ...(inspection.port !== undefined
      ? { portMode: 'fixed' as const, fixedPort: inspection.port }
      : {}),
  };
  return patch;
}

export function BasaltProfileFields({
  value,
  scannedBasaltArtifacts,
  onChange,
  onAutoName,
  onInspectConfig,
}: BasaltProfileFieldsProps) {
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspection, setInspection] = useState<BasaltConfigInspection | null>(null);
  const inspectSeqRef = useRef(0);

  const modelFiles = scannedBasaltArtifacts.filter((a) => a.kind === 'model');
  const configFiles = scannedBasaltArtifacts.filter((a) => a.kind === 'config');

  async function runInspect(targetPath: string, applyFirstModel: boolean) {
    const clean = targetPath.trim();
    if (!clean) return;
    const seq = ++inspectSeqRef.current;
    setInspecting(true);
    setInspectError(null);
    try {
      const result = await onInspectConfig(clean);
      if (seq !== inspectSeqRef.current) return;
      setInspection(result);
      const first = result.models[0];
      if (applyFirstModel && first) {
        onChange(applyModelSummaryToPatch(first, result, value.launchMode));
        onAutoName?.(first.alias);
      }
    } catch (err) {
      if (seq !== inspectSeqRef.current) return;
      setInspection(null);
      setInspectError(err instanceof Error ? err.message : 'Failed to inspect Basalt config.');
    } finally {
      if (seq === inspectSeqRef.current) {
        setInspecting(false);
      }
    }
  }

  return (
    <>
      <div>
        <span className="block text-xs font-medium text-ink-secondary mb-1.5">
          Basalt Launch Mode
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChange({ launchMode: 'model' })}
            className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
              value.launchMode === 'model'
                ? 'border-accent-border bg-accent-tint text-ink-primary font-medium'
                : 'border-border-default bg-well text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <div>Model File (.basalt)</div>
            <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
              Structured CLI flags
            </div>
          </button>
          <button
            type="button"
            onClick={() => onChange({ launchMode: 'config' })}
            className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
              value.launchMode === 'config'
                ? 'border-accent-border bg-accent-tint text-ink-primary font-medium'
                : 'border-border-default bg-well text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <div>Config File (basalt_config.json)</div>
            <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
              Run via --config
            </div>
          </button>
        </div>
      </div>

      {value.launchMode === 'config' ? (
        <div className="space-y-2.5">
          <div>
            <label
              className="block text-xs font-medium text-ink-secondary mb-1"
              htmlFor="basalt-config-path"
            >
              Basalt Config JSON Path
            </label>
            <div className="flex gap-2">
              <input
                id="basalt-config-path"
                type="text"
                required
                value={value.configPath}
                onChange={(e) => {
                  inspectSeqRef.current += 1;
                  setInspection(null);
                  setInspectError(null);
                  setInspecting(false);
                  onChange({ configPath: e.target.value });
                }}
                placeholder="C:\AI\basalt\basalt_config.json"
                className="flex-1 rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!value.configPath.trim() || inspecting}
                onClick={() => void runInspect(value.configPath, true)}
              >
                {inspecting ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileCode2 className="h-3.5 w-3.5 text-accent" />
                )}
                Inspect
              </Button>
            </div>
            {configFiles.length > 0 && (
              <select
                aria-label="Pick scanned Basalt config"
                value=""
                onChange={(e) => {
                  const picked = configFiles.find((f) => f.path === e.target.value);
                  if (picked) {
                    onChange({ configPath: picked.path });
                    void runInspect(picked.path, true);
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary"
              >
                <option value="">Quick-fill from scanned Basalt configs…</option>
                {configFiles.map((c) => (
                  <option key={c.path} value={c.path}>
                    {c.name} ({c.path})
                  </option>
                ))}
              </select>
            )}
          </div>

          {inspectError && (
            <p className="rounded-lg border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger">
              {inspectError}
            </p>
          )}

          {inspection && (
            <div className="rounded-xl border border-border-subtle bg-well/70 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-accent">
                  Detected {inspection.models.length} model
                  {inspection.models.length === 1 ? '' : 's'}
                </span>
                {inspection.port !== undefined && (
                  <span className="font-mono text-[11px] tabular-nums text-ink-secondary">
                    config port: {inspection.port}
                  </span>
                )}
              </div>
              <div>
                <label
                  className="block text-xs font-medium text-ink-secondary mb-1"
                  htmlFor="basalt-config-alias-select"
                >
                  Target Model Alias
                </label>
                <select
                  id="basalt-config-alias-select"
                  value={value.alias}
                  onChange={(e) => {
                    const selected = inspection.models.find((m) => m.alias === e.target.value);
                    if (selected) {
                      onChange(applyModelSummaryToPatch(selected, inspection, 'config'));
                      onAutoName?.(selected.alias);
                    } else {
                      onChange({ alias: e.target.value });
                    }
                  }}
                  className="w-full rounded-lg border border-border-default bg-surface px-2.5 py-1.5 font-mono text-xs text-ink-primary"
                >
                  {inspection.models.map((m) => (
                    <option key={m.alias} value={m.alias}>
                      {m.alias} — {m.modelPath}
                      {m.contextWindow ? ` (ctx ${m.contextWindow.toLocaleString()})` : ''}
                      {m.kv ? ` [${m.kv}]` : ''}
                      {m.vramReserveMib !== undefined ? ` · vram-res ${m.vramReserveMib} MiB` : ''}
                      {m.ramReserveMib !== undefined ? ` · ram-res ${m.ramReserveMib} MiB` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {!inspection && (
            <div>
              <label
                className="block text-xs font-medium text-ink-secondary mb-1"
                htmlFor="basalt-config-alias"
              >
                Target Model Alias (optional, defaults to first model in config)
              </label>
              <input
                id="basalt-config-alias"
                type="text"
                value={value.alias}
                onChange={(e) => onChange({ alias: e.target.value })}
                placeholder="e.g. qwen4"
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
              />
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-cfg-ctx">
                Context Window
              </label>
              <input
                id="basalt-cfg-ctx"
                type="number"
                min={512}
                step={1}
                value={value.contextWindow}
                onChange={(e) => onChange({ contextWindow: Number(e.target.value) })}
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-cfg-max-tok">
                Max Tokens
              </label>
              <input
                id="basalt-cfg-max-tok"
                type="number"
                min={128}
                step={1}
                value={value.maxTokens}
                onChange={(e) => onChange({ maxTokens: Number(e.target.value) })}
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-cfg-port-mode">
                Port Mode
              </label>
              <select
                id="basalt-cfg-port-mode"
                value={value.portMode}
                onChange={(e) => onChange({ portMode: e.target.value as PortMode })}
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 text-xs text-ink-primary"
              >
                <option value="auto">Auto (Isolated)</option>
                <option value="fixed">Fixed Port</option>
              </select>
            </div>
            {value.portMode === 'fixed' && (
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-cfg-fixed-port">
                  Port
                </label>
                <input
                  id="basalt-cfg-fixed-port"
                  type="number"
                  min={1024}
                  max={65535}
                  value={value.fixedPort}
                  onChange={(e) => onChange({ fixedPort: Number(e.target.value) })}
                  className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary"
                />
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label
              className="block text-xs font-medium text-ink-secondary mb-1"
              htmlFor="basalt-model-path"
            >
              Basalt Pack Path (.basalt)
            </label>
            <input
              id="basalt-model-path"
              type="text"
              required
              value={value.modelPath}
              onChange={(e) => onChange({ modelPath: e.target.value })}
              placeholder="C:\AI\models\Qwen4-35B-A3B-NVFP4.basalt"
              className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
            />
            {modelFiles.length > 0 && (
              <select
                aria-label="Pick scanned .basalt model"
                value=""
                onChange={(e) => {
                  const picked = modelFiles.find((f) => f.path === e.target.value);
                  if (picked) {
                    onChange({ modelPath: picked.path });
                    onAutoName?.(picked.name);
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary"
              >
                <option value="">Quick-fill from scanned .basalt packs…</option>
                {modelFiles.map((m) => (
                  <option key={m.path} value={m.path}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            {configFiles.length > 0 && (
              <select
                aria-label="Import settings from basalt_config.json"
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    void runInspect(e.target.value, true);
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary"
              >
                <option value="">Import settings from scanned basalt_config.json…</option>
                {configFiles.map((c) => (
                  <option key={c.path} value={c.path}>
                    {c.name} ({c.path})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-alias">
                API Alias (optional)
              </label>
              <input
                id="basalt-alias"
                type="text"
                value={value.alias}
                onChange={(e) => onChange({ alias: e.target.value })}
                placeholder="e.g. qwen4"
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-ctx">
                Max Context
              </label>
              <input
                id="basalt-ctx"
                type="number"
                min={512}
                step={1}
                value={value.contextWindow}
                onChange={(e) => onChange({ contextWindow: Number(e.target.value) })}
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-max-tok">
                Max Tokens
              </label>
              <input
                id="basalt-max-tok"
                type="number"
                min={128}
                step={1}
                value={value.maxTokens}
                onChange={(e) => onChange({ maxTokens: Number(e.target.value) })}
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-kv">
                KV Cache
              </label>
              <select
                id="basalt-kv"
                value={value.kv}
                onChange={(e) => onChange({ kv: e.target.value as BasaltKvType | '' })}
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary"
              >
                <option value="">Engine default</option>
                {BASALT_KV_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-vision">
                Vision
              </label>
              <select
                id="basalt-vision"
                value={value.vision}
                onChange={(e) => onChange({ vision: e.target.value })}
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary"
              >
                <option value="">Default (off)</option>
                {BASALT_VISION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-gpu">
                GPU
              </label>
              <input
                id="basalt-gpu"
                type="text"
                value={value.gpu}
                onChange={(e) => onChange({ gpu: e.target.value })}
                placeholder="0 or all"
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-max-running">
                Max Running
              </label>
              <input
                id="basalt-max-running"
                type="number"
                min={1}
                max={64}
                value={value.maxRunning}
                onChange={(e) => onChange({ maxRunning: e.target.value })}
                placeholder="1"
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-vram-res">
                VRAM Reserve MiB
              </label>
              <input
                id="basalt-vram-res"
                type="number"
                min={0}
                max={65536}
                value={value.vramReserveMib}
                onChange={(e) => onChange({ vramReserveMib: e.target.value })}
                placeholder="auto"
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-ram-res">
                RAM Reserve MiB
              </label>
              <input
                id="basalt-ram-res"
                type="number"
                min={0}
                max={1048576}
                value={value.ramReserveMib}
                onChange={(e) => onChange({ ramReserveMib: e.target.value })}
                placeholder="2048"
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-effort">
                Reasoning Effort
              </label>
              <select
                id="basalt-effort"
                value={value.reasoningEffort}
                onChange={(e) =>
                  onChange({ reasoningEffort: e.target.value as BasaltReasoningEffort | '' })
                }
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary"
              >
                <option value="">Template default</option>
                {BASALT_EFFORT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-port-mode">
                Port Mode
              </label>
              <select
                id="basalt-port-mode"
                value={value.portMode}
                onChange={(e) => onChange({ portMode: e.target.value as PortMode })}
                className="w-full rounded-xl border border-border-default bg-well px-3 py-2 text-xs text-ink-primary"
              >
                <option value="auto">Auto (Isolated)</option>
                <option value="fixed">Fixed Port</option>
              </select>
            </div>
            {value.portMode === 'fixed' && (
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-fixed-port">
                  Port
                </label>
                <input
                  id="basalt-fixed-port"
                  type="number"
                  min={1024}
                  max={65535}
                  value={value.fixedPort}
                  onChange={(e) => onChange({ fixedPort: Number(e.target.value) })}
                  className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary"
                />
              </div>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-5 pt-1">
        <label className="inline-flex items-center gap-2 text-xs text-ink-primary cursor-pointer">
          <input
            type="checkbox"
            checked={value.reasoning}
            onChange={(e) => onChange({ reasoning: e.target.checked })}
            className="accent-accent"
          />
          Reasoning / Thinking capable
        </label>
        <label className="inline-flex items-center gap-2 text-xs text-ink-primary cursor-pointer">
          <input
            type="checkbox"
            checked={value.openBrowser}
            onChange={(e) => onChange({ openBrowser: e.target.checked })}
            className="accent-accent"
          />
          Open Basalt web console on load (--open)
        </label>
      </div>

      <div>
        <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="basalt-extra">
          Extra Basalt Flags (space-separated)
        </label>
        <input
          id="basalt-extra"
          type="text"
          value={value.extraArgsText}
          onChange={(e) => onChange({ extraArgsText: e.target.value })}
          placeholder="e.g. --spec 8 --temperature 0.6"
          className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
        />
      </div>
    </>
  );
}

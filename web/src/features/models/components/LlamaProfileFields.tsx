import type { LlamaCacheType, PortMode, ScannedGguf } from '@/core/domain/models';

const CACHE_OPTIONS: LlamaCacheType[] = ['f16', 'bf16', 'q8_0', 'q5_1', 'q5_0', 'q4_1', 'q4_0'];

export interface LlamaFormState {
  ggufPath: string;
  mmprojPath: string;
  contextWindow: number;
  maxTokens: number;
  gpuLayers: number;
  flashAttn: boolean;
  reasoning: boolean;
  cacheTypeK: LlamaCacheType;
  cacheTypeV: LlamaCacheType;
  parallelSlots: number;
  portMode: PortMode;
  fixedPort: number;
  extraArgsText: string;
}

export interface LlamaProfileFieldsProps {
  value: LlamaFormState;
  scannedGgufs: ScannedGguf[];
  onChange: (patch: Partial<LlamaFormState>) => void;
  onAutoName?: (suggestedName: string) => void;
}

export function LlamaProfileFields({
  value,
  scannedGgufs,
  onChange,
  onAutoName,
}: LlamaProfileFieldsProps) {
  const modelFiles = scannedGgufs.filter((g) => g.kind === 'model');
  const mmprojFiles = scannedGgufs.filter((g) => g.kind === 'mmproj');

  return (
    <>
      <div>
        <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-gguf">
          GGUF Model Path
        </label>
        <input
          id="prof-gguf"
          type="text"
          required
          value={value.ggufPath}
          onChange={(e) => onChange({ ggufPath: e.target.value })}
          placeholder="C:\AI\models\Qwen3.8-27B-IQ4_XS.gguf"
          className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
        />
        {modelFiles.length > 0 && (
          <select
            aria-label="Pick scanned GGUF"
            value=""
            onChange={(e) => {
              const picked = modelFiles.find((f) => f.path === e.target.value);
              if (picked) {
                onChange({ ggufPath: picked.path });
                onAutoName?.(picked.name);
              }
            }}
            className="mt-1.5 w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary"
          >
            <option value="">Quick-fill from scanned GGUFs…</option>
            {modelFiles.map((g) => (
              <option key={g.path} value={g.path}>
                {g.name} ({g.shardCount > 1 ? `${g.shardCount} shards` : 'single'})
              </option>
            ))}
          </select>
        )}
      </div>

      <div>
        <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-mmproj">
          Vision Projector mmproj Path (optional)
        </label>
        <input
          id="prof-mmproj"
          type="text"
          value={value.mmprojPath}
          onChange={(e) => onChange({ mmprojPath: e.target.value })}
          placeholder="Leave blank for text-only models"
          className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
        />
        {mmprojFiles.length > 0 && (
          <select
            aria-label="Pick scanned mmproj"
            value=""
            onChange={(e) => {
              if (e.target.value) onChange({ mmprojPath: e.target.value });
            }}
            className="mt-1.5 w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary"
          >
            <option value="">Quick-fill scanned mmproj…</option>
            {mmprojFiles.map((g) => (
              <option key={g.path} value={g.path}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-ctx">
            Context Window
          </label>
          <input
            id="prof-ctx"
            type="number"
            min={512}
            step={512}
            value={value.contextWindow}
            onChange={(e) => onChange({ contextWindow: Number(e.target.value) })}
            className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-max-tok">
            Max Tokens
          </label>
          <input
            id="prof-max-tok"
            type="number"
            min={128}
            step={128}
            value={value.maxTokens}
            onChange={(e) => onChange({ maxTokens: Number(e.target.value) })}
            className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-ngl">
            GPU Layers (-1 = all)
          </label>
          <input
            id="prof-ngl"
            type="number"
            min={-1}
            max={999}
            value={value.gpuLayers}
            onChange={(e) => onChange({ gpuLayers: Number(e.target.value) })}
            className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-np">
            Parallel Slots
          </label>
          <input
            id="prof-np"
            type="number"
            min={1}
            max={16}
            value={value.parallelSlots}
            onChange={(e) => onChange({ parallelSlots: Number(e.target.value) })}
            className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs tabular-nums text-ink-primary outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-ctk">
            KV Cache K
          </label>
          <select
            id="prof-ctk"
            value={value.cacheTypeK}
            onChange={(e) => onChange({ cacheTypeK: e.target.value as LlamaCacheType })}
            className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary"
          >
            {CACHE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-ctv">
            KV Cache V
          </label>
          <select
            id="prof-ctv"
            value={value.cacheTypeV}
            onChange={(e) => onChange({ cacheTypeV: e.target.value as LlamaCacheType })}
            className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary"
          >
            {CACHE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-port-mode">
            Port Mode
          </label>
          <select
            id="prof-port-mode"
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
            <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-fixed-port">
              Port
            </label>
            <input
              id="prof-fixed-port"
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

      <div className="flex flex-wrap gap-5 pt-1">
        <label className="inline-flex items-center gap-2 text-xs text-ink-primary cursor-pointer">
          <input
            type="checkbox"
            checked={value.flashAttn}
            onChange={(e) => onChange({ flashAttn: e.target.checked })}
            className="accent-accent"
          />
          Flash Attention (`--flash-attn on`)
        </label>
        <label className="inline-flex items-center gap-2 text-xs text-ink-primary cursor-pointer">
          <input
            type="checkbox"
            checked={value.reasoning}
            onChange={(e) => onChange({ reasoning: e.target.checked })}
            className="accent-accent"
          />
          Reasoning / Thinking capable
        </label>
      </div>

      <div>
        <label className="block text-xs font-medium text-ink-secondary mb-1" htmlFor="prof-extra">
          Extra llama-server Flags (space-separated)
        </label>
        <input
          id="prof-extra"
          type="text"
          value={value.extraArgsText}
          onChange={(e) => onChange({ extraArgsText: e.target.value })}
          placeholder="e.g. --temp 0.6 --top-p 0.95 --spec-type ngram-simple"
          className="w-full rounded-xl border border-border-default bg-well px-3 py-2 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
        />
      </div>
    </>
  );
}

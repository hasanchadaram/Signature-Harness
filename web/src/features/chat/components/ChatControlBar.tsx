import { AlertTriangle, Brain, Check, FolderOpen, X } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import type { ActiveModelStatus } from '@/core/domain/models';
import type { ContextUsage } from '@/core/domain/chat';
import type { PiThinkingLevel } from '@/core/domain/pi';
import { ContextMeter } from './ContextMeter';

const THINKING_LEVELS: Array<{ value: PiThinkingLevel; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'X-High' },
  { value: 'max', label: 'Max' },
];

function shortFolder(fullPath: string): string {
  const clean = fullPath.replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || clean || 'Workspace';
}

export interface ChatControlBarProps {
  workspacePath: string;
  thinkingLevel: PiThinkingLevel;
  activeModel: ActiveModelStatus;
  contextUsage: ContextUsage | null;
  disabled: boolean;
  onChangeWorkspace: (path: string) => Promise<void>;
  onChangeThinking: (level: PiThinkingLevel) => Promise<void>;
  onOpenModels: () => void;
}

export const ChatControlBar = memo(function ChatControlBar({
  workspacePath,
  thinkingLevel,
  activeModel,
  contextUsage,
  disabled,
  onChangeWorkspace,
  onChangeThinking,
  onOpenModels,
}: ChatControlBarProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(workspacePath);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(workspacePath);
  }, [workspacePath]);

  async function saveWorkspace() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onChangeWorkspace(trimmed);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="region"
      aria-label="Coding session controls"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-rail/60 px-3 sm:px-5 py-2"
    >
      <div className="flex min-w-0 flex-1 sm:flex-initial flex-wrap items-center gap-2">
        {editing ? (
          <div className="flex w-full sm:w-auto items-center gap-1 rounded-lg border border-accent-border bg-well px-2 py-1">
            <FolderOpen className="h-3.5 w-3.5 text-accent shrink-0" />
            <input
              type="text"
              aria-label="Workspace directory"
              value={draft}
              disabled={saving}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void saveWorkspace();
                } else if (e.key === 'Escape') {
                  setEditing(false);
                  setDraft(workspacePath);
                }
              }}
              className="min-w-0 flex-1 sm:w-80 bg-transparent font-mono text-xs text-ink-primary outline-none"
            />
            <button
              type="button"
              aria-label="Save workspace directory"
              disabled={saving}
              onClick={() => void saveWorkspace()}
              className="p-1.5 sm:p-1 text-ok hover:bg-elevated rounded cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Cancel workspace edit"
              onClick={() => {
                setEditing(false);
                setDraft(workspacePath);
              }}
              className="p-1.5 sm:p-1 text-ink-muted hover:bg-elevated rounded cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={disabled || !workspacePath}
            title={workspacePath || 'Workspace'}
            onClick={() => {
              setDraft(workspacePath);
              setEditing(true);
            }}
            className="inline-flex min-h-9 sm:min-h-8 items-center gap-1.5 rounded-lg border border-border-default bg-surface px-2.5 py-1 text-xs text-ink-primary hover:border-accent-border hover:bg-elevated transition-colors cursor-pointer disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-accent shrink-0" />
            <span className="font-mono text-[11px] truncate max-w-[180px] sm:max-w-[200px]">
              {workspacePath ? shortFolder(workspacePath) : 'Default workspace'}
            </span>
          </button>
        )}

        <label className="inline-flex min-h-9 sm:min-h-8 items-center gap-1.5 rounded-lg border border-border-default bg-surface px-2.5 py-1 text-xs text-ink-secondary">
          <Brain className="h-3.5 w-3.5 text-accent shrink-0" />
          <select
            aria-label="Thinking level"
            value={thinkingLevel}
            disabled={disabled}
            onChange={(e) => void onChangeThinking(e.target.value as PiThinkingLevel)}
            className="bg-transparent font-mono text-[11px] text-ink-primary outline-none cursor-pointer"
          >
            {THINKING_LEVELS.map((lvl) => (
              <option key={lvl.value} value={lvl.value} className="bg-surface text-ink-primary">
                {lvl.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-2">
        <ContextMeter usage={contextUsage} />
        {activeModel.state !== 'loaded' && (
          <button
            type="button"
            onClick={onOpenModels}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-warn/30 bg-warn-tint px-2.5 py-1 text-xs text-warn hover:bg-warn/20 transition-colors cursor-pointer"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Load a model to run Pi</span>
          </button>
        )}
      </div>
    </div>
  );
});

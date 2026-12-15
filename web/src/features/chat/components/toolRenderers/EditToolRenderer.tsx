import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ExecutionStep } from '@/core/domain/chat';
import { cn } from '@/shared/utils/cn';

const MAX_INLINE_DIFF_LINES = 300;

interface DiffStats {
  added: number;
  removed: number;
  totalLines: number;
}

function computeDiffStats(text: string): DiffStats {
  if (!text) return { added: 0, removed: 0, totalLines: 0 };
  let added = 0;
  let removed = 0;
  let totalLines = 0;
  let start = 0;
  while (start <= text.length) {
    const end = text.indexOf('\n', start);
    const lineEnd = end === -1 ? text.length : end;
    totalLines += 1;
    if (lineEnd > start) {
      const first = text.charCodeAt(start);
      if (first === 43 && !text.startsWith('+++', start)) {
        added += 1;
      } else if (first === 45 && !text.startsWith('---', start)) {
        removed += 1;
      }
    }
    if (end === -1) break;
    start = end + 1;
  }
  return { added, removed, totalLines };
}

export const EditToolRenderer = memo(function EditToolRenderer({ step }: { step: ExecutionStep }) {
  const userToggledRef = useRef(false);
  const prevStatusRef = useRef(step.status);
  const [expanded, setExpanded] = useState(step.status === 'running');
  const [showAllLines, setShowAllLines] = useState(false);
  const diffText = step.diff || step.output || '';

  useEffect(() => {
    const wasRunning = prevStatusRef.current === 'running';
    const isRunning = step.status === 'running';
    if (wasRunning && !isRunning && !userToggledRef.current) {
      setExpanded(false);
    } else if (!wasRunning && isRunning && !userToggledRef.current) {
      setExpanded(true);
    }
    prevStatusRef.current = step.status;
  }, [step.status]);

  const stats = useMemo(() => computeDiffStats(diffText), [diffText]);
  const lines = useMemo(() => {
    if (!expanded || !diffText) return [];
    const all = diffText.split('\n');
    return showAllLines || all.length <= MAX_INLINE_DIFF_LINES
      ? all
      : all.slice(0, MAX_INLINE_DIFF_LINES);
  }, [expanded, diffText, showAllLines]);

  const truncatedCount =
    expanded && !showAllLines && stats.totalLines > MAX_INLINE_DIFF_LINES
      ? stats.totalLines - MAX_INLINE_DIFF_LINES
      : 0;

  return (
    <div className="mt-1 space-y-1">
      {step.argsSummary && (
        <p className="font-mono text-[11px] text-ink-secondary">{step.argsSummary}</p>
      )}
      {diffText && (
        <div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                userToggledRef.current = true;
                setExpanded((prev) => !prev);
              }}
              className="font-mono text-[10px] text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              {expanded ? 'Hide diff' : 'Show diff'}
            </button>
            {(stats.added > 0 || stats.removed > 0) && (
              <span className="font-mono text-[10px] tabular-nums">
                {stats.added > 0 && <span className="text-ok">+{stats.added}</span>}
                {stats.added > 0 && stats.removed > 0 && (
                  <span className="text-ink-muted"> / </span>
                )}
                {stats.removed > 0 && <span className="text-danger">-{stats.removed}</span>}
              </span>
            )}
          </div>
          {expanded && (
            <div className="mt-1 rounded-lg border border-border-subtle bg-well p-2.5">
              <pre className="max-h-60 overflow-auto font-mono text-[11px] leading-relaxed">
                {lines.map((line, i) => (
                  <span
                    key={i}
                    className={cn(
                      'block',
                      line.startsWith('+') && !line.startsWith('+++')
                        ? 'text-ok'
                        : line.startsWith('-') && !line.startsWith('---')
                          ? 'text-danger'
                          : line.startsWith('@@')
                            ? 'text-stream'
                            : 'text-ink-secondary',
                    )}
                  >
                    {line}
                  </span>
                ))}
              </pre>
              {truncatedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllLines(true)}
                  className="mt-1.5 font-mono text-[10px] tabular-nums text-accent hover:text-accent-strong cursor-pointer"
                >
                  Show all {stats.totalLines} lines (+{truncatedCount} hidden)
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

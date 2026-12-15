import { ChevronDown, ChevronRight, Terminal } from 'lucide-react';
import { useState } from 'react';
import type { ModelLogEntry } from '@/core/domain/models';
import { cn } from '@/shared/utils/cn';

export interface RuntimeLogWellProps {
  logs: ModelLogEntry[];
}

export function RuntimeLogWell({ logs }: RuntimeLogWellProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="rounded-2xl border border-border-default bg-surface overflow-hidden">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-elevated/40 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 text-xs font-semibold text-ink-primary">
          <Terminal className="h-4 w-4 text-accent" />
          <span>Runtime Logs</span>
          <span className="font-mono text-[11px] tabular-nums text-ink-muted">
            ({logs.length} lines)
          </span>
        </span>
        {expanded ? (
          <ChevronDown className="h-4 w-4 text-ink-muted" />
        ) : (
          <ChevronRight className="h-4 w-4 text-ink-muted" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-border-subtle bg-well p-3 max-h-64 overflow-y-auto font-mono text-[11px] leading-relaxed">
          {logs.length === 0 ? (
            <p className="text-ink-muted">No runtime logs yet.</p>
          ) : (
            logs.map((entry, idx) => (
              <div
                key={`${entry.timestamp}-${idx}`}
                className={cn(
                  'whitespace-pre-wrap break-all',
                  entry.stream === 'system'
                    ? 'text-accent'
                    : entry.stream === 'stderr'
                      ? 'text-ink-secondary'
                      : 'text-ink-primary',
                )}
              >
                <span className="text-ink-muted select-none">
                  [{entry.timestamp.slice(11, 19)}]
                </span>{' '}
                {entry.line}
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}

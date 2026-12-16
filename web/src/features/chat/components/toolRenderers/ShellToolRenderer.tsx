import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ExecutionStep } from '@/core/domain/chat';
import { cn } from '@/shared/utils/cn';

function countLines(text: string): number {
  let count = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

export const ShellToolRenderer = memo(function ShellToolRenderer({ step }: { step: ExecutionStep }) {
  const userToggledRef = useRef(false);
  const prevStatusRef = useRef(step.status);
  const [expanded, setExpanded] = useState(step.status === 'running');
  const hasOutput = Boolean(step.output?.trim());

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

  const lineCount = useMemo(
    () => (step.output && hasOutput ? countLines(step.output) : 0),
    [step.output, hasOutput],
  );

  return (
    <div className="mt-1 space-y-1.5">
      {step.argsSummary && (
        <div className="rounded-lg border border-border-subtle bg-well px-2.5 py-1.5 font-mono text-[11px] text-ink-primary overflow-x-auto [overflow-wrap:anywhere]">
          <span className="text-accent select-none">$ </span>
          {step.argsSummary}
        </div>
      )}
      {hasOutput && (
        <div>
          <button
            type="button"
            onClick={() => {
              userToggledRef.current = true;
              setExpanded((prev) => !prev);
            }}
            className={cn(
              'font-mono text-[10px] tabular-nums hover:text-ink-primary cursor-pointer',
              step.isError ? 'text-danger' : 'text-ink-muted',
            )}
          >
            {expanded
              ? 'Hide output'
              : step.isError
                ? `Show error output (${lineCount} ${lineCount === 1 ? 'line' : 'lines'})`
                : `Show output (${lineCount} ${lineCount === 1 ? 'line' : 'lines'})`}
          </button>
          {expanded && (
            <pre
              className={cn(
                'mt-1 max-h-56 overflow-auto rounded-lg border border-border-subtle bg-well p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words',
                step.isError ? 'text-danger' : 'text-ink-secondary',
              )}
            >
              {step.output}
            </pre>
          )}
        </div>
      )}
    </div>
  );
});

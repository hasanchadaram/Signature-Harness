import { memo, useState } from 'react';
import type { ExecutionStep } from '@/core/domain/chat';

export const DefaultToolRenderer = memo(function DefaultToolRenderer({ step }: { step: ExecutionStep }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="mt-1 space-y-1">
      {step.argsSummary && (
        <p className="font-mono text-[11px] text-ink-secondary break-all">{step.argsSummary}</p>
      )}
      {step.output && (
        <div>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="font-mono text-[10px] text-ink-muted hover:text-ink-primary cursor-pointer"
          >
            {expanded ? 'Hide result' : 'Show result'}
          </button>
          {expanded && (
            <pre className="mt-1 max-h-48 overflow-auto rounded-lg border border-border-subtle bg-well p-2.5 font-mono text-[11px] text-ink-secondary whitespace-pre-wrap break-words">
              {step.output}
            </pre>
          )}
        </div>
      )}
    </div>
  );
});

import {
  ChevronDown,
  ChevronRight,
  Info,
  LoaderCircle,
  Minimize2,
  RotateCw,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useToolTraceRegistry } from '@/core/container/AppServicesContext';
import type { ToolTraceRendererRegistry } from '@/core/extensions/toolTraceRegistry';
import type { ExecutionStep, StepKind, StepStatus } from '@/core/domain/chat';
import { formatElapsedSeconds, summarizeTraceState } from '@/features/chat/utils/tracePreview';
import { cn } from '@/shared/utils/cn';
import { formatDuration } from '@/shared/utils/format';

const FOLD_THRESHOLD = 6;
const RECENT_VISIBLE_COUNT = 4;

export interface ExecutionTraceProps {
  steps: ExecutionStep[];
  defaultExpanded?: boolean;
  isStreaming?: boolean;
  isContinuation?: boolean;
  suppressAutoCollapse?: boolean;
  className?: string;
}

function stepIcon(kind: StepKind) {
  if (kind === 'tool_call') return <Wrench className="h-3.5 w-3.5" />;
  if (kind === 'compaction') return <Minimize2 className="h-3.5 w-3.5" />;
  if (kind === 'retry') return <RotateCw className="h-3.5 w-3.5" />;
  if (kind === 'system') return <Info className="h-3.5 w-3.5" />;
  return <Sparkles className="h-3.5 w-3.5" />;
}

function dotColor(status: StepStatus): string {
  if (status === 'completed') return 'bg-ok';
  if (status === 'failed') return 'bg-danger';
  return 'bg-stream animate-pulse';
}

const ThinkingStepDetail = memo(function ThinkingStepDetail({
  detail,
  status,
  suppressAutoCollapse = false,
}: {
  detail: string;
  status: StepStatus;
  suppressAutoCollapse?: boolean;
}) {
  const userToggledRef = useRef(false);
  const prevStatusRef = useRef(status);
  const [expanded, setExpanded] = useState(status === 'running');

  useEffect(() => {
    const wasRunning = prevStatusRef.current === 'running';
    const isRunning = status === 'running';
    if (wasRunning && !isRunning && !userToggledRef.current && !suppressAutoCollapse) {
      setExpanded(false);
    } else if (!wasRunning && isRunning && !userToggledRef.current) {
      setExpanded(true);
    }
    prevStatusRef.current = status;
  }, [status, suppressAutoCollapse]);

  return (
    <div className="mt-1 space-y-1">
      {expanded ? (
        <p className="max-h-40 overflow-y-auto overscroll-contain rounded-lg border border-border-subtle bg-well/60 px-2.5 py-2 text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap">
          {detail}
        </p>
      ) : (
        <p className="truncate text-xs text-ink-muted">{detail}</p>
      )}
      <button
        type="button"
        onClick={() => {
          userToggledRef.current = true;
          setExpanded((prev) => !prev);
        }}
        className="font-mono text-[10px] text-ink-muted hover:text-ink-primary cursor-pointer"
      >
        {expanded ? 'Hide reasoning' : 'Show reasoning'}
      </button>
    </div>
  );
});

const TraceStepItem = memo(function TraceStepItem({
  step,
  registry,
  suppressAutoCollapse = false,
}: {
  step: ExecutionStep;
  registry: ToolTraceRendererRegistry;
  suppressAutoCollapse?: boolean;
}) {
  return (
    <li className="relative pl-5">
      <span
        aria-hidden="true"
        className={cn('absolute left-1 top-1.5 h-2 w-2 rounded-full', dotColor(step.status))}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-ink-primary">
          <span className="text-accent">{stepIcon(step.kind)}</span>
          <span className="font-mono">{step.label}</span>
        </span>
        {step.durationMs !== undefined && (
          <span className="font-mono text-[11px] tabular-nums text-ink-muted">
            {formatDuration(step.durationMs)}
          </span>
        )}
      </div>

      {step.kind === 'tool_call' ? (
        registry.resolve(step.toolName)(step)
      ) : step.kind === 'thinking' && step.detail ? (
        <ThinkingStepDetail
          detail={step.detail}
          status={step.status}
          suppressAutoCollapse={suppressAutoCollapse}
        />
      ) : step.detail ? (
        <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap">
          {step.detail}
        </p>
      ) : null}
    </li>
  );
});

function useActiveStepElapsedSeconds(activeStepId: string | undefined): number {
  const [state, setState] = useState<{ stepId: string; seconds: number } | null>(null);

  useEffect(() => {
    if (!activeStepId) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setState({
        stepId: activeStepId,
        seconds: Math.floor((Date.now() - startedAt) / 1000),
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeStepId]);

  if (!activeStepId || !state || state.stepId !== activeStepId) return 0;
  return state.seconds;
}

export const ExecutionTrace = memo(function ExecutionTrace({
  steps,
  defaultExpanded = false,
  isStreaming = false,
  isContinuation = false,
  suppressAutoCollapse = false,
  className = 'mb-3',
}: ExecutionTraceProps) {
  const registry = useToolTraceRegistry();
  const { hasRunning, latestRunningId, failedCount, preview } = useMemo(
    () => summarizeTraceState(steps, isStreaming),
    [steps, isStreaming],
  );
  const elapsedSec = useActiveStepElapsedSeconds(latestRunningId);
  const [expanded, setExpanded] = useState(Boolean(defaultExpanded));
  const [showAllSteps, setShowAllSteps] = useState(false);

  const { visibleSteps, hiddenCount, hiddenFailedCount } = useMemo(() => {
    if (steps.length <= FOLD_THRESHOLD || showAllSteps) {
      return { visibleSteps: steps, hiddenCount: 0, hiddenFailedCount: 0 };
    }
    const splitIndex = steps.length - RECENT_VISIBLE_COUNT;
    const earlier = steps.slice(0, splitIndex);
    const recent = steps.slice(splitIndex);
    const earlyRunning: ExecutionStep[] = [];
    let hidden = 0;
    let hiddenFailed = 0;
    for (const step of earlier) {
      if (step.status === 'running') {
        earlyRunning.push(step);
      } else {
        hidden += 1;
        if (step.status === 'failed') hiddenFailed += 1;
      }
    }
    return {
      visibleSteps: [...earlyRunning, ...recent],
      hiddenCount: hidden,
      hiddenFailedCount: hiddenFailed,
    };
  }, [steps, showAllSteps]);

  if (steps.length === 0) return null;

  return (
    <div className={cn('rounded-xl border border-border-subtle bg-well/80 overflow-hidden', className)}>
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full flex-col gap-1.5 px-3 py-2 text-left text-xs text-ink-secondary hover:bg-elevated/50 transition-colors cursor-pointer"
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 font-mono text-[11px]">
            {hasRunning ? (
              <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-stream" />
            ) : expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            )}
            <span className="shrink-0">Agent Trace</span>
            {isContinuation && <span className="shrink-0 text-ink-muted">· continued</span>}
            <span className="shrink-0 text-ink-muted tabular-nums">
              · {steps.length} {steps.length === 1 ? 'step' : 'steps'}
            </span>
            {failedCount > 0 && (
              <span className="shrink-0 rounded-md bg-danger-tint px-1.5 py-0.5 text-[10px] tabular-nums text-danger">
                {failedCount} failed
              </span>
            )}
          </span>
          <span className="shrink-0 font-mono text-[11px] text-ink-muted">
            {expanded ? 'Hide' : 'Inspect'}
          </span>
        </div>

        {!expanded && preview && (
          <div className="w-full space-y-0.5 border-t border-border-subtle pt-1.5 pl-5">
            <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
              <span
                className={cn(
                  'flex min-w-0 items-center gap-1.5',
                  preview.mode === 'running' ? 'text-stream' : 'text-ink-muted',
                )}
              >
                <span className="shrink-0 text-accent">{stepIcon(preview.step.kind)}</span>
                <span className="truncate">{preview.headline}</span>
              </span>
              {(preview.extraRunningCount > 0 || (preview.mode === 'running' && elapsedSec >= 1)) && (
                <span className="flex shrink-0 items-center gap-2 text-[10px] tabular-nums text-ink-muted">
                  {preview.extraRunningCount > 0 && (
                    <span className="text-ink-secondary">+{preview.extraRunningCount} active</span>
                  )}
                  {preview.mode === 'running' && elapsedSec >= 1 && (
                    <span>{formatElapsedSeconds(elapsedSec)}</span>
                  )}
                </span>
              )}
            </div>
            {preview.tailLine && (
              <p className="truncate font-mono text-[11px] text-ink-muted">{preview.tailLine}</p>
            )}
          </div>
        )}
      </button>

      {expanded && (
        <div className="border-t border-border-subtle px-3 py-2.5 space-y-2.5">
          {steps.length > FOLD_THRESHOLD && (
            <div className="flex items-center justify-between">
              {!showAllSteps && hiddenCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowAllSteps(true)}
                  className="font-mono text-[10px] tabular-nums text-accent hover:text-accent-strong cursor-pointer"
                >
                  Show {hiddenCount} earlier {hiddenCount === 1 ? 'step' : 'steps'}
                  {hiddenFailedCount > 0 ? ` (${hiddenFailedCount} failed)` : ''}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAllSteps(false)}
                  className="font-mono text-[10px] text-ink-muted hover:text-ink-primary cursor-pointer"
                >
                  Collapse earlier steps
                </button>
              )}
            </div>
          )}

          <ol className="space-y-2.5">
            {visibleSteps.map((step) => (
              <TraceStepItem
                key={step.id}
                step={step}
                registry={registry}
                suppressAutoCollapse={suppressAutoCollapse}
              />
            ))}
          </ol>
        </div>
      )}
    </div>
  );
});

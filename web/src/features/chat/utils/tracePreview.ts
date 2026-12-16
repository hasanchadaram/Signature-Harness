import type { ExecutionStep } from '@/core/domain/chat';

export interface TracePreview {
  mode: 'running' | 'recent';
  step: ExecutionStep;
  headline: string;
  tailLine?: string;
  extraRunningCount: number;
}

export interface TraceStateSummary {
  hasRunning: boolean;
  latestRunningId?: string;
  failedCount: number;
  preview: TracePreview | null;
}

/**
 * Returns the final non-empty trimmed line from streaming text/output without splitting the full buffer.
 */
export function extractLastNonEmptyLine(text: string | undefined): string | undefined {
  if (!text) return undefined;
  let end = text.length;
  while (end > 0) {
    const ch = text.charCodeAt(end - 1);
    if (ch !== 10 && ch !== 13 && ch !== 32 && ch !== 9) break;
    end -= 1;
  }
  if (end === 0) return undefined;

  let start = end;
  while (start > 0) {
    const ch = text.charCodeAt(start - 1);
    if (ch === 10 || ch === 13) break;
    start -= 1;
  }
  const line = text.slice(start, end).trim();
  return line || undefined;
}

/**
 * Formats whole elapsed seconds using compact tabular units for active trace telemetry.
 */
export function formatElapsedSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 1) return '';
  const whole = Math.floor(seconds);
  if (whole < 60) return `${whole}s`;
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}m ${secs}s`;
}

/**
 * Derives collapsed Option B preview telemetry from execution steps and message stream state.
 */
export function summarizeTraceState(
  steps: readonly ExecutionStep[],
  isStreaming: boolean,
): TraceStateSummary {
  if (steps.length === 0) {
    return { hasRunning: false, failedCount: 0, preview: null };
  }

  let failedCount = 0;
  let runningCount = 0;
  let latestRunning: ExecutionStep | undefined;

  for (const step of steps) {
    if (step.status === 'failed') failedCount += 1;
    if (step.status === 'running') {
      runningCount += 1;
      latestRunning = step;
    }
  }

  if (latestRunning) {
    const headline = latestRunning.argsSummary
      ? `${latestRunning.label} · ${latestRunning.argsSummary}`
      : `${latestRunning.label}…`;
    const tailSource = latestRunning.output ?? latestRunning.detail;
    return {
      hasRunning: true,
      latestRunningId: latestRunning.id,
      failedCount,
      preview: {
        mode: 'running',
        step: latestRunning,
        headline,
        tailLine: extractLastNonEmptyLine(tailSource),
        extraRunningCount: runningCount - 1,
      },
    };
  }

  if (isStreaming) {
    const latestStep = steps[steps.length - 1];
    const headline = latestStep.argsSummary
      ? `Last: ${latestStep.label} · ${latestStep.argsSummary}`
      : `Last: ${latestStep.label}`;
    return {
      hasRunning: false,
      failedCount,
      preview: {
        mode: 'recent',
        step: latestStep,
        headline,
        extraRunningCount: 0,
      },
    };
  }

  return {
    hasRunning: false,
    failedCount,
    preview: null,
  };
}

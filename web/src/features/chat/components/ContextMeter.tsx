import { memo } from 'react';
import type { ContextUsage } from '@/core/domain/chat';
import { cn } from '@/shared/utils/cn';

function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

function toneForPercent(percent: number | null): { bar: string; text: string } {
  if (percent === null) return { bar: 'bg-stream', text: 'text-ink-secondary' };
  if (percent >= 90) return { bar: 'bg-danger', text: 'text-danger' };
  if (percent >= 70) return { bar: 'bg-warn', text: 'text-warn' };
  return { bar: 'bg-ok', text: 'text-ink-secondary' };
}

export interface ContextMeterProps {
  usage: ContextUsage | null;
}

/**
 * Per-chat context-window fill telemetry: tokens used vs. the model's context
 * window, rendered as a compact monospace meter (tabular-nums per design system).
 */
export const ContextMeter = memo(function ContextMeter({ usage }: ContextMeterProps) {
  if (!usage || (usage.tokens === null && usage.contextWindow === null)) return null;

  if (usage.tokens === null && usage.contextWindow !== null) {
    const label = `— / ${formatTokens(usage.contextWindow)} ctx`;
    return (
      <div
        role="meter"
        aria-label="Context window usage"
        aria-valuetext="Context usage unknown after compaction"
        aria-valuemin={0}
        aria-valuemax={100}
        title="Context usage will update after the next model response"
        className="inline-flex min-h-8 items-center gap-2 rounded-lg border border-border-default bg-surface px-2.5 py-1"
      >
        <div className="h-1.5 w-16 sm:w-24 overflow-hidden rounded-full bg-well">
          <div
            className="h-full rounded-full bg-stream transition-[width] duration-300"
            style={{ width: '0%' }}
          />
        </div>
        <span className="font-mono text-[11px] tabular-nums text-ink-secondary">{label}</span>
      </div>
    );
  }

  const tokens = usage.tokens!;
  const tone = toneForPercent(usage.percent);
  const clampedPercent =
    usage.percent !== null ? Math.min(100, Math.max(0, usage.percent)) : null;
  const width =
    clampedPercent !== null
      ? clampedPercent
      : usage.contextWindow
        ? Math.min(100, Math.max(0, (tokens / usage.contextWindow) * 100))
        : 0;
  const label =
    usage.contextWindow !== null
      ? `${formatTokens(tokens)} / ${formatTokens(usage.contextWindow)} ctx${
          usage.percent !== null ? ` · ${usage.percent.toFixed(1)}%` : ''
        }`
      : `${formatTokens(tokens)} ctx`;

  return (
    <div
      role="meter"
      aria-label="Context window usage"
      aria-valuenow={clampedPercent ?? undefined}
      aria-valuemin={0}
      aria-valuemax={100}
      title={
        usage.percent !== null
          ? `Context filled: ${tokens.toLocaleString()} of ${usage.contextWindow?.toLocaleString()} tokens (${usage.percent.toFixed(1)}%)`
          : `Context tokens: ${tokens.toLocaleString()}`
      }
      className="inline-flex min-h-8 items-center gap-2 rounded-lg border border-border-default bg-surface px-2.5 py-1"
    >
      <div className="h-1.5 w-16 sm:w-24 overflow-hidden rounded-full bg-well">
        <div
          className={cn('h-full rounded-full transition-[width] duration-300', tone.bar)}
          style={{ width: `${width}%` }}
        />
      </div>
      <span className={cn('font-mono text-[11px] tabular-nums', tone.text)}>{label}</span>
    </div>
  );
});
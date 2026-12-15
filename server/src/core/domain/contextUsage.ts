import type { ContextUsage } from '@signature-harness/contracts';

export function buildContextUsage(
  tokens: number | null,
  contextWindow: number | null,
): ContextUsage {
  const percent =
    tokens !== null && contextWindow !== null && contextWindow > 0
      ? Math.round((tokens / contextWindow) * 1000) / 10
      : null;
  return { tokens, contextWindow, percent };
}

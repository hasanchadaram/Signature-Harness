import { describe, expect, it } from 'vitest';
import { buildContextUsage } from '../../src/core/domain/contextUsage.js';

describe('buildContextUsage', () => {
  it('computes rounded percentage to one decimal place when tokens and contextWindow are valid', () => {
    expect(buildContextUsage(12_120, 65_536)).toEqual({
      tokens: 12_120,
      contextWindow: 65_536,
      percent: 18.5,
    });
    expect(buildContextUsage(0, 32_768)).toEqual({
      tokens: 0,
      contextWindow: 32_768,
      percent: 0,
    });
  });

  it('returns null percent when tokens or contextWindow are null or non-positive', () => {
    expect(buildContextUsage(null, 65_536)).toEqual({
      tokens: null,
      contextWindow: 65_536,
      percent: null,
    });
    expect(buildContextUsage(1_000, null)).toEqual({
      tokens: 1_000,
      contextWindow: null,
      percent: null,
    });
    expect(buildContextUsage(1_000, 0)).toEqual({
      tokens: 1_000,
      contextWindow: 0,
      percent: null,
    });
  });
});

import { describe, expect, it } from 'vitest';
import { classifyAndCollapseGgufFiles } from '../../src/core/domain/ggufCollapse.js';

describe('classifyAndCollapseGgufFiles', () => {
  it('collapses multi-part shards to shard 00001 and separates mmproj files', () => {
    const out = classifyAndCollapseGgufFiles([
      { fullPath: 'C:/models/Qwen3-00002-of-00003.gguf', sizeBytes: 5_000 },
      { fullPath: 'C:/models/Qwen3-00001-of-00003.gguf', sizeBytes: 4_000 },
      { fullPath: 'C:/models/Qwen3-00003-of-00003.gguf', sizeBytes: 3_000 },
      { fullPath: 'C:/models/mmproj-Qwen3-f16.gguf', sizeBytes: 1_200 },
      { fullPath: 'C:/models/README.md', sizeBytes: 200 },
    ]);

    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      name: 'Qwen3',
      kind: 'model',
      shardCount: 3,
      totalBytes: 12_000,
    });
    expect(out[0].path).toContain('00001-of-00003.gguf');
    expect(out[1]).toMatchObject({
      name: 'mmproj-Qwen3-f16',
      kind: 'mmproj',
      shardCount: 1,
      totalBytes: 1_200,
    });
  });
});

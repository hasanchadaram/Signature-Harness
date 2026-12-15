import path from 'node:path';
import type { ScannedGguf } from '@signature-harness/contracts';

export interface GgufFileEntry {
  fullPath: string;
  sizeBytes: number;
}

const SHARD_PATTERN = /^(.+)-(\d{5})-of-(\d{5})\.gguf$/i;
const MMPROJ_PATTERN = /(^|[-_.])mmproj([-_.]|$)/i;

/**
 * Classifies `.gguf` files into model vs mmproj projectors and collapses multi-part shards
 * (`foo-00001-of-00003.gguf`) into a single logical entry pointing at shard 00001.
 */
export function classifyAndCollapseGgufFiles(entries: readonly GgufFileEntry[]): ScannedGguf[] {
  interface ShardBucket {
    firstPath: string;
    firstIndex: number;
    expectedTotal: number;
    count: number;
    totalBytes: number;
    baseName: string;
  }

  const results: ScannedGguf[] = [];
  const shardGroups = new Map<string, ShardBucket>();

  for (const entry of entries) {
    const normalizedPath = path.normalize(entry.fullPath);
    const fileName = path.basename(normalizedPath);
    if (!fileName.toLowerCase().endsWith('.gguf')) {
      continue;
    }

    const shardMatch = SHARD_PATTERN.exec(fileName);
    if (shardMatch) {
      const baseName = shardMatch[1];
      const shardIdx = Number.parseInt(shardMatch[2], 10);
      const shardTotal = Number.parseInt(shardMatch[3], 10);
      const dir = path.dirname(normalizedPath);
      const key = `${dir.toLowerCase()}::${baseName.toLowerCase()}::${shardTotal}`;
      const existing = shardGroups.get(key);
      if (!existing) {
        shardGroups.set(key, {
          firstPath: normalizedPath,
          firstIndex: shardIdx,
          expectedTotal: shardTotal,
          count: 1,
          totalBytes: entry.sizeBytes,
          baseName,
        });
      } else {
        existing.count += 1;
        existing.totalBytes += entry.sizeBytes;
        if (shardIdx < existing.firstIndex) {
          existing.firstIndex = shardIdx;
          existing.firstPath = normalizedPath;
        }
      }
      continue;
    }

    const kind: 'model' | 'mmproj' = MMPROJ_PATTERN.test(fileName) ? 'mmproj' : 'model';
    results.push({
      name: fileName.replace(/\.gguf$/i, ''),
      path: normalizedPath,
      kind,
      shardCount: 1,
      totalBytes: entry.sizeBytes,
    });
  }

  for (const bucket of shardGroups.values()) {
    const kind: 'model' | 'mmproj' = MMPROJ_PATTERN.test(bucket.baseName) ? 'mmproj' : 'model';
    results.push({
      name: bucket.baseName,
      path: bucket.firstPath,
      kind,
      shardCount: Math.max(bucket.count, bucket.expectedTotal),
      totalBytes: bucket.totalBytes,
    });
  }

  results.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'model' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return results;
}

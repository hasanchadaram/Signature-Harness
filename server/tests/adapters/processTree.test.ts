import { describe, expect, it } from 'vitest';
import { collectDescendantPids } from '../../src/adapters/runtimes/processTree.js';

describe('collectDescendantPids', () => {
  it('collects root and multi-level descendant PIDs while ignoring cycles and unrelated processes', () => {
    const pairs = [
      { pid: 200, parentPid: 100 }, // basalt.exe -> python.exe
      { pid: 300, parentPid: 200 }, // python.exe -> basalt.exe --serve
      { pid: 301, parentPid: 200 }, // python.exe -> basalt-vision.exe
      { pid: 100, parentPid: 300 }, // artificial cycle back to root
      { pid: 999, parentPid: 1 }, // unrelated
    ];

    expect(collectDescendantPids(100, pairs)).toEqual([100, 200, 300, 301]);
    expect(collectDescendantPids(555, pairs)).toEqual([555]);
    expect(collectDescendantPids(0, pairs)).toEqual([]);
  });
});

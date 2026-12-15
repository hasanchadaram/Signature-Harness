import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { ProcessTreeController } from '../../core/ports/runtimePort.js';

const execFileAsync = promisify(execFile);

export interface ProcessParentPair {
  pid: number;
  parentPid: number;
}

/**
 * Computes `[rootPid, ...descendantPids]` via breadth-first traversal, guarded against cycles.
 */
export function collectDescendantPids(
  rootPid: number,
  pairs: ReadonlyArray<ProcessParentPair>,
): number[] {
  if (!Number.isInteger(rootPid) || rootPid <= 0) return [];
  const childrenByParent = new Map<number, number[]>();
  for (const pair of pairs) {
    if (!Number.isInteger(pair.pid) || pair.pid <= 0) continue;
    if (!Number.isInteger(pair.parentPid) || pair.parentPid <= 0) continue;
    const list = childrenByParent.get(pair.parentPid);
    if (list) {
      list.push(pair.pid);
    } else {
      childrenByParent.set(pair.parentPid, [pair.pid]);
    }
  }

  const visited = new Set<number>([rootPid]);
  const queue: number[] = [rootPid];
  for (let i = 0; i < queue.length; i += 1) {
    const current = queue[i];
    const children = childrenByParent.get(current);
    if (!children) continue;
    for (const childPid of children) {
      if (!visited.has(childPid)) {
        visited.add(childPid);
        queue.push(childPid);
      }
    }
  }
  return queue;
}

export class WindowsProcessTreeController implements ProcessTreeController {
  isAlive(pid: number): boolean {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      return code === 'EPERM';
    }
  }

  async listTreePids(rootPid: number): Promise<number[]> {
    if (!Number.isInteger(rootPid) || rootPid <= 0) return [];

    if (process.platform === 'win32') {
      try {
        const { stdout } = await execFileAsync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId)" }',
          ],
          { windowsHide: true, timeout: 5_000 },
        );
        const pairs: ProcessParentPair[] = [];
        for (const line of stdout.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const [pidRaw, ppidRaw] = trimmed.split(',');
          const pid = Number.parseInt(pidRaw ?? '', 10);
          const parentPid = Number.parseInt(ppidRaw ?? '', 10);
          if (Number.isInteger(pid) && Number.isInteger(parentPid)) {
            pairs.push({ pid, parentPid });
          }
        }
        return collectDescendantPids(rootPid, pairs);
      } catch {
        return [rootPid];
      }
    }

    try {
      const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,ppid='], { timeout: 5_000 });
      const pairs: ProcessParentPair[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 2) continue;
        const pid = Number.parseInt(parts[0], 10);
        const parentPid = Number.parseInt(parts[1], 10);
        if (Number.isInteger(pid) && Number.isInteger(parentPid)) {
          pairs.push({ pid, parentPid });
        }
      }
      return collectDescendantPids(rootPid, pairs);
    } catch {
      return [rootPid];
    }
  }

  async killTree(pid: number): Promise<void> {
    if (!Number.isInteger(pid) || pid <= 0) return;

    if (process.platform === 'win32') {
      try {
        await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          windowsHide: true,
          timeout: 10_000,
        });
      } catch {
        // Process already exited or inaccessible.
      }
      return;
    }

    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        return;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 400));
    if (this.isAlive(pid)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Ignore already dead process.
      }
    }
  }
}

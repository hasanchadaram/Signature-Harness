import type { ActiveModelStatus, ModelLogEntry, ModelScanResult } from '@signature-harness/contracts';

export interface ActiveModelCoordinatorPort {
  getActiveStatus(): ActiveModelStatus;
  getLogs(): ModelLogEntry[];
  loadProfile(profileId: string): Promise<ActiveModelStatus>;
  unloadActive(): Promise<ActiveModelStatus>;
}

export interface ProcessTreeController {
  killTree(pid: number): Promise<void>;
  isAlive(pid: number): boolean;
  listTreePids?(rootPid: number): Promise<number[]>;
}

export interface ModelDirectoryScannerPort {
  scanDirectory(directory: string, registeredBuildPaths: ReadonlySet<string>): Promise<ModelScanResult>;
}

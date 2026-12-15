import type { BasaltLaunchConfig, ModelLaunchConfig } from '@signature-harness/contracts';

export type {
  ActiveModelState,
  ActiveModelStatus,
  BasaltConfigInspection,
  BasaltConfigModelSummary,
  BasaltKvType,
  BasaltLaunchConfig,
  BasaltLaunchMode,
  BasaltReasoningEffort,
  EngineBuild,
  EngineBuildCreate,
  EngineBuildUpdate,
  KnownRuntimeType,
  LlamaCacheType,
  LlamaLaunchConfig,
  ModelLaunchConfig,
  ModelLogEntry,
  ModelProfile,
  ModelProfileCreate,
  ModelProfileUpdate,
  ModelScanResult,
  PortMode,
  ScannedBasaltArtifact,
  ScannedBuild,
  ScannedGguf,
} from '@signature-harness/contracts';

export function isBasaltLaunchConfig(config: ModelLaunchConfig): config is BasaltLaunchConfig {
  return config.runtimeType === 'basalt';
}

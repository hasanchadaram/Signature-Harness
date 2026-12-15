import type { FeatureModuleRegistry } from '@/core/extensions/registry';
import type { ToolTraceRendererRegistry } from '@/core/extensions/toolTraceRegistry';
import type { ChatReaderPort, ChatStreamPort, ChatWriterPort } from '@/core/ports/chatPort';
import type { ModelCatalogPort, ModelLifecyclePort } from '@/core/ports/modelsPort';
import type { VramControlPort, VramTelemetryPort } from '@/core/ports/vramPort';

/**
 * Dependency inversion container wiring segregated ports and extension registries
 * without exposing concrete adapter implementations to feature modules.
 */
export interface AppContainer {
  chatReader: ChatReaderPort;
  chatWriter: ChatWriterPort;
  chatStream: ChatStreamPort;
  modelCatalog: ModelCatalogPort;
  modelLifecycle: ModelLifecyclePort;
  vramTelemetry: VramTelemetryPort;
  vramControl: VramControlPort;
  registry: FeatureModuleRegistry;
  toolRenderers?: ToolTraceRendererRegistry;
}

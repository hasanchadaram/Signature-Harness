import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { AppContainer } from './appContainer';
import type { FeatureModuleRegistry } from '@/core/extensions/registry';
import { ToolTraceRendererRegistry } from '@/core/extensions/toolTraceRegistry';
import type { ChatReaderPort, ChatStreamPort, ChatWriterPort } from '@/core/ports/chatPort';
import type { ModelCatalogPort, ModelLifecyclePort } from '@/core/ports/modelsPort';
import type { VramControlPort, VramTelemetryPort } from '@/core/ports/vramPort';

const AppServicesContext = createContext<AppContainer | null>(null);
const EMPTY_TOOL_REGISTRY = new ToolTraceRendererRegistry();

export interface AppServicesProviderProps {
  container: AppContainer;
  children: ReactNode;
}

export function AppServicesProvider({ container, children }: AppServicesProviderProps) {
  return (
    <AppServicesContext.Provider value={container}>
      {children}
    </AppServicesContext.Provider>
  );
}

function useRequiredContainer(): AppContainer {
  const ctx = useContext(AppServicesContext);
  if (!ctx) {
    throw new Error('AppServicesProvider must wrap components accessing workbench services.');
  }
  return ctx;
}

export function useChatReader(): ChatReaderPort {
  return useRequiredContainer().chatReader;
}

export function useChatWriter(): ChatWriterPort {
  return useRequiredContainer().chatWriter;
}

export function useChatStream(): ChatStreamPort {
  return useRequiredContainer().chatStream;
}

export function useModelCatalog(): ModelCatalogPort {
  return useRequiredContainer().modelCatalog;
}

export function useModelLifecycle(): ModelLifecyclePort {
  return useRequiredContainer().modelLifecycle;
}

export function useVramTelemetry(): VramTelemetryPort {
  return useRequiredContainer().vramTelemetry;
}

export function useVramControl(): VramControlPort {
  return useRequiredContainer().vramControl;
}

export function useFeatureRegistry(): FeatureModuleRegistry {
  return useRequiredContainer().registry;
}

export function useToolTraceRegistry(): ToolTraceRendererRegistry {
  return useRequiredContainer().toolRenderers ?? EMPTY_TOOL_REGISTRY;
}

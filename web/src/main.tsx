import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/plus-jakarta-sans';
import './styles/theme.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiChatAdapter } from '@/adapters/api/apiChatAdapter';
import { ApiModelsAdapter } from '@/adapters/api/apiModelsAdapter';
import { ApiVramAdapter } from '@/adapters/api/apiVramAdapter';
import { HttpClient } from '@/adapters/transport/httpClient';
import { resolveWsUrl, WorkbenchWsClient } from '@/adapters/transport/wsClient';
import type { AppContainer } from '@/core/container/appContainer';
import { AppServicesProvider } from '@/core/container/AppServicesContext';
import { FeatureModuleRegistry } from '@/core/extensions/registry';
import { chatFeatureModule } from '@/features/chat';
import { createDefaultToolTraceRegistry } from '@/features/chat/components/toolRenderers';
import { modelsFeatureModule } from '@/features/models';
import { vramFeatureModule } from '@/features/vram';
import { WorkbenchShell } from '@/shell/WorkbenchShell';

function bootstrap(): AppContainer {
  const http = new HttpClient('/api/v1');
  const ws = new WorkbenchWsClient(resolveWsUrl('/ws'));

  const chatAdapter = new ApiChatAdapter(http, ws);
  const modelsAdapter = new ApiModelsAdapter(http, ws);
  const vramAdapter = new ApiVramAdapter(http, ws);

  const registry = new FeatureModuleRegistry()
    .register(chatFeatureModule)
    .register(modelsFeatureModule)
    .register(vramFeatureModule);

  return {
    chatReader: chatAdapter,
    chatWriter: chatAdapter,
    chatStream: chatAdapter,
    modelCatalog: modelsAdapter,
    modelLifecycle: modelsAdapter,
    vramTelemetry: vramAdapter,
    vramControl: vramAdapter,
    registry,
    toolRenderers: createDefaultToolTraceRegistry(),
  };
}

const container = bootstrap();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppServicesProvider container={container}>
      <WorkbenchShell />
    </AppServicesProvider>
  </StrictMode>,
);

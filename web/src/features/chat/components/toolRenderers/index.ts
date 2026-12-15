import { createElement } from 'react';
import { ToolTraceRendererRegistry } from '@/core/extensions/toolTraceRegistry';
import { DefaultToolRenderer } from './DefaultToolRenderer';
import { EditToolRenderer } from './EditToolRenderer';
import { FileToolRenderer } from './FileToolRenderer';
import { SearchToolRenderer } from './SearchToolRenderer';
import { ShellToolRenderer } from './ShellToolRenderer';

export function createDefaultToolTraceRegistry(): ToolTraceRendererRegistry {
  return new ToolTraceRendererRegistry()
    .registerMany(['powershell', 'bash'], (step) => createElement(ShellToolRenderer, { step }))
    .register('edit', (step) => createElement(EditToolRenderer, { step }))
    .registerMany(['read', 'write'], (step) => createElement(FileToolRenderer, { step }))
    .registerMany(['grep', 'find', 'ls'], (step) => createElement(SearchToolRenderer, { step }))
    .setFallback((step) => createElement(DefaultToolRenderer, { step }));
}

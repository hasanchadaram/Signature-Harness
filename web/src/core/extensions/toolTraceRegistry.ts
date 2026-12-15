import type { ReactNode } from 'react';
import type { ExecutionStep } from '@/core/domain/chat';

export type ToolTraceRenderer = (step: ExecutionStep) => ReactNode;

/**
 * OCP registry mapping Pi tool names (`powershell`, `edit`, `read`, etc.) to dedicated trace renderers.
 */
export class ToolTraceRendererRegistry {
  private readonly renderers = new Map<string, ToolTraceRenderer>();
  private fallbackRenderer: ToolTraceRenderer = () => null;

  register(toolName: string, renderer: ToolTraceRenderer): this {
    this.renderers.set(toolName.toLowerCase(), renderer);
    return this;
  }

  registerMany(toolNames: readonly string[], renderer: ToolTraceRenderer): this {
    for (const name of toolNames) {
      this.register(name, renderer);
    }
    return this;
  }

  setFallback(renderer: ToolTraceRenderer): this {
    this.fallbackRenderer = renderer;
    return this;
  }

  resolve(toolName?: string): ToolTraceRenderer {
    if (!toolName) return this.fallbackRenderer;
    return this.renderers.get(toolName.toLowerCase()) ?? this.fallbackRenderer;
  }
}

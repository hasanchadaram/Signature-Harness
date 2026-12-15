import { describe, expect, it } from 'vitest';
import type { ExecutionStep } from '@/core/domain/chat';
import { ToolTraceRendererRegistry } from '@/core/extensions/toolTraceRegistry';

describe('ToolTraceRendererRegistry', () => {
  it('resolves case-insensitive tool renderers and falls back cleanly', () => {
    const registry = new ToolTraceRendererRegistry()
      .registerMany(['powershell', 'bash'], (s) => `shell:${s.label}`)
      .register('edit', (s) => `edit:${s.label}`)
      .setFallback((s) => `default:${s.label}`);

    const psStep: ExecutionStep = {
      id: '1',
      kind: 'tool_call',
      label: 'powershell',
      toolName: 'PowerShell',
      status: 'completed',
    };
    const unknownStep: ExecutionStep = {
      id: '2',
      kind: 'tool_call',
      label: 'custom_mcp',
      toolName: 'custom_mcp',
      status: 'completed',
    };

    expect(registry.resolve(psStep.toolName)(psStep)).toBe('shell:powershell');
    expect(registry.resolve('EDIT')(psStep)).toBe('edit:powershell');
    expect(registry.resolve(unknownStep.toolName)(unknownStep)).toBe('default:custom_mcp');
  });
});

import type { ChatMessage, ChatMessageBlock } from '@/core/domain/chat';

/**
 * Resolves the chronological blocks for a chat message, filtering empty blocks
 * and falling back to legacy `{ steps, content }` ordering when `blocks` is absent.
 */
export function resolveMessageBlocks(
  message: Pick<ChatMessage, 'content' | 'steps' | 'blocks'>,
): ChatMessageBlock[] {
  if (message.blocks && message.blocks.length > 0) {
    return message.blocks.filter((block) =>
      block.type === 'trace' ? block.steps.length > 0 : block.content.trim().length > 0,
    );
  }

  const fallback: ChatMessageBlock[] = [];
  if (message.steps && message.steps.length > 0) {
    fallback.push({ id: 'legacy-trace', type: 'trace', steps: message.steps });
  }
  if (message.content.trim().length > 0) {
    fallback.push({ id: 'legacy-text', type: 'text', content: message.content });
  }
  return fallback;
}

/**
 * Extracts the final non-empty assistant response text for Copy and summary display.
 */
export function getFinalResponseText(
  message: Pick<ChatMessage, 'content' | 'blocks'>,
): string {
  if (message.blocks && message.blocks.length > 0) {
    for (let i = message.blocks.length - 1; i >= 0; i -= 1) {
      const block = message.blocks[i];
      if (block.type === 'text' && block.content.trim().length > 0) {
        return block.content;
      }
    }
  }
  return message.content;
}

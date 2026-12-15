import { ArrowUp, CornerDownRight, Square, Zap } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import type { PiQueueState, PiSlashCommand } from '@/core/domain/pi';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { SlashCommandMenu } from './SlashCommandMenu';

export interface ChatComposerProps {
  streaming: boolean;
  disabled?: boolean;
  commands?: PiSlashCommand[];
  queue?: PiQueueState;
  onSend: (content: string) => Promise<void>;
  onSteer?: (content: string) => Promise<void>;
  onFollowUp?: (content: string) => Promise<void>;
  onClearQueue?: () => Promise<void>;
  onStop: () => void;
}

export const ChatComposer = memo(function ChatComposer({
  streaming,
  disabled = false,
  commands = [],
  queue = { steering: [], followUp: [] },
  onSend,
  onSteer,
  onFollowUp,
  onClearQueue,
  onStop,
}: ChatComposerProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const showSlashMenu = !streaming && value.startsWith('/') && !value.includes(' ') && commands.length > 0;
  const hasQueued = queue.steering.length > 0 || queue.followUp.length > 0;

  async function submit() {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    if (streaming) {
      if (onSteer) {
        setValue('');
        await onSteer(trimmed);
      }
      return;
    }
    setValue('');
    await onSend(trimmed);
  }

  async function handleFollowUp() {
    const trimmed = value.trim();
    if (!trimmed || !streaming || !onFollowUp) return;
    setValue('');
    await onFollowUp(trimmed);
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    void submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <div className="border-t border-border-subtle bg-canvas/90 backdrop-blur-md px-3 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {hasQueued && (
        <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface/80 px-3 py-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {queue.steering.map((msg, i) => (
              <Badge key={`st-${i}`} tone="accent">
                Steer: {msg}
              </Badge>
            ))}
            {queue.followUp.map((msg, i) => (
              <Badge key={`fu-${i}`} tone="stream">
                Follow-up: {msg}
              </Badge>
            ))}
          </div>
          {onClearQueue && (
            <button
              type="button"
              onClick={() => void onClearQueue()}
              className="font-mono text-[11px] text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              Clear queue
            </button>
          )}
        </div>
      )}

      {showSlashMenu && (
        <SlashCommandMenu
          query={value}
          commands={commands}
          onSelect={(name) => {
            setValue(`/${name} `);
            textareaRef.current?.focus();
          }}
        />
      )}

      <form
        onSubmit={handleFormSubmit}
        className="mx-auto flex w-full max-w-3xl items-end gap-2 rounded-2xl border border-border-default bg-surface p-2 focus-within:border-accent-border transition-colors"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            streaming
              ? 'Type to steer or queue a follow-up...'
              : 'Message Pi... (/ for commands, Enter to send, Shift+Enter for newline)'
          }
          aria-label="Prompt input"
          className="min-h-10 max-h-44 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-ink-primary placeholder:text-ink-muted outline-none"
        />

        {streaming ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {value.trim() && onSteer && (
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                aria-label="Steer active turn"
              >
                <Zap className="h-3.5 w-3.5 text-accent" />
                <span className="hidden sm:inline">Steer</span>
              </Button>
            )}
            {value.trim() && onFollowUp && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-label="Queue follow-up"
                onClick={() => void handleFollowUp()}
              >
                <CornerDownRight className="h-3.5 w-3.5 text-stream" />
                <span className="hidden sm:inline">Follow-up</span>
              </Button>
            )}
            <Button
              variant="danger"
              onClick={onStop}
              aria-label="Stop generation"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span className="hidden sm:inline">Stop</span>
            </Button>
          </div>
        ) : (
          <Button
            type="submit"
            variant="primary"
            disabled={disabled || !value.trim()}
            aria-label="Send message"
            className="shrink-0"
          >
            <ArrowUp className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </Button>
        )}
      </form>
    </div>
  );
});

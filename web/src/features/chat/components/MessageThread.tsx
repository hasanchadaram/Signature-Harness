import { Check, Copy, TerminalSquare } from 'lucide-react';
import { memo, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatMessage } from '@/core/domain/chat';
import { ExecutionTrace } from './ExecutionTrace';
import { Badge } from '@/shared/ui/Badge';
import { cn } from '@/shared/utils/cn';

const REMARK_PLUGINS = [remarkGfm];

export interface MessageThreadProps {
  messages: ChatMessage[];
}

const CopyMessageButton = memo(function CopyMessageButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable in non-HTTPS/restricted contexts.
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label="Copy message"
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] text-ink-muted hover:text-ink-primary hover:bg-elevated transition-colors cursor-pointer"
    >
      {copied ? <Check className="h-3 w-3 text-ok" /> : <Copy className="h-3 w-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
});

const MessageItem = memo(function MessageItem({ message }: { message: ChatMessage }) {
  if (message.role === 'user') {
    return (
      <div className="sh-message-virtual flex justify-end">
        <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-sm border border-accent-border bg-accent-tint px-4 py-3 text-sm leading-relaxed text-ink-primary whitespace-pre-wrap">
          {message.content}
        </div>
      </div>
    );
  }

  const isStreaming = message.status === 'streaming';
  return (
    <article
      className={cn(
        'rounded-2xl border border-border-subtle bg-surface/90 p-4 sm:p-5',
        !isStreaming && 'sh-message-virtual',
      )}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-accent">
            Pi
          </span>
          {isStreaming && (
            <Badge tone="stream" dot pulse>
              Streaming
            </Badge>
          )}
          {message.status === 'cancelled' && <Badge tone="warn">Stopped</Badge>}
          {message.status === 'failed' && <Badge tone="danger">Failed</Badge>}
        </div>
        {message.content && <CopyMessageButton text={message.content} />}
      </div>

      {message.steps && message.steps.length > 0 && (
        <ExecutionTrace
          steps={message.steps}
          defaultExpanded={isStreaming}
          isStreaming={isStreaming}
        />
      )}

      {message.content ? (
        <div className="sh-prose">
          <Markdown remarkPlugins={REMARK_PLUGINS}>{message.content}</Markdown>
        </div>
      ) : isStreaming ? (
        <p className="font-mono text-xs text-ink-muted animate-pulse">Generating response...</p>
      ) : null}

      {message.error && (
        <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger">
          {message.error}
        </p>
      )}
    </article>
  );
});

export const MessageThread = memo(function MessageThread({ messages }: MessageThreadProps) {
  if (messages.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-center py-16 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-accent-border bg-accent-tint text-accent">
          <TerminalSquare className="h-6 w-6" />
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-ink-primary">
          Signature Harness 0.1.0
        </h2>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">
          Local-first coding workbench powered by Pi and Harness-managed llama.cpp models.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-6">
      {messages.map((message) => (
        <MessageItem key={message.id} message={message} />
      ))}
    </div>
  );
});

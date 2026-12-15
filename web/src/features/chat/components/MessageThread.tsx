import { Check, Copy, TerminalSquare } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatMessage } from '@/core/domain/chat';
import { getFinalResponseText, resolveMessageBlocks } from '@/features/chat/utils/messageBlocks';
import { Badge } from '@/shared/ui/Badge';
import { cn } from '@/shared/utils/cn';
import { ExecutionTrace } from './ExecutionTrace';

const REMARK_PLUGINS = [remarkGfm];

export interface MessageThreadProps {
  messages: ChatMessage[];
  suppressAutoCollapse?: boolean;
}

const MarkdownBlock = memo(function MarkdownBlock({ content }: { content: string }) {
  return (
    <div className="sh-prose">
      <Markdown remarkPlugins={REMARK_PLUGINS}>{content}</Markdown>
    </div>
  );
});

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

const MessageItem = memo(function MessageItem({
  message,
  suppressAutoCollapse = false,
}: {
  message: ChatMessage;
  suppressAutoCollapse?: boolean;
}) {
  const blocks = useMemo(() => resolveMessageBlocks(message), [message]);
  const copyText = useMemo(() => getFinalResponseText(message), [message]);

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
  const lastBlock = blocks[blocks.length - 1];
  const showGeneratingIndicator =
    isStreaming &&
    (blocks.length === 0 ||
      (lastBlock?.type === 'trace' && !lastBlock.steps.some((s) => s.status === 'running')));

  let traceSeen = 0;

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
        {copyText && <CopyMessageButton text={copyText} />}
      </div>

      {blocks.length > 0 && (
        <div className="space-y-3">
          {blocks.map((block, idx) => {
            if (block.type === 'trace') {
              const isLastBlock = idx === blocks.length - 1;
              const isContinuation = traceSeen > 0;
              traceSeen += 1;
              const hasRunningStep = block.steps.some((s) => s.status === 'running');
              const isBlockStreaming = isStreaming && isLastBlock;
              return (
                <ExecutionTrace
                  key={block.id}
                  steps={block.steps}
                  defaultExpanded={isBlockStreaming || hasRunningStep}
                  isStreaming={isBlockStreaming}
                  isContinuation={isContinuation}
                  suppressAutoCollapse={suppressAutoCollapse}
                  className="mb-0"
                />
              );
            }
            return <MarkdownBlock key={block.id} content={block.content} />;
          })}
        </div>
      )}

      {showGeneratingIndicator && (
        <p
          className={cn(
            'font-mono text-xs text-ink-muted animate-pulse',
            blocks.length > 0 && 'mt-3',
          )}
        >
          Generating response...
        </p>
      )}

      {message.error && (
        <p role="alert" className="mt-3 rounded-lg border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger">
          {message.error}
        </p>
      )}
    </article>
  );
});

export const MessageThread = memo(function MessageThread({
  messages,
  suppressAutoCollapse = false,
}: MessageThreadProps) {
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
        <MessageItem
          key={message.id}
          message={message}
          suppressAutoCollapse={suppressAutoCollapse}
        />
      ))}
    </div>
  );
});

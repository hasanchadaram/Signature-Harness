import { ArrowDown } from 'lucide-react';
import { useCallback } from 'react';
import type { PiThinkingLevel } from '@/core/domain/pi';
import { useAutoScroll } from '@/features/chat/hooks/useAutoScroll';
import { useChatSession } from '@/features/chat/hooks/useChatSession';
import { ChatComposer } from './ChatComposer';
import { ChatControlBar } from './ChatControlBar';
import { extractChatIdFromRoute } from './ChatSidebarList';
import { MessageThread } from './MessageThread';
import { PiStatusStrip } from './PiStatusStrip';
import { PiUiPromptCard } from './PiUiPromptCard';

export interface ChatWorkspaceProps {
  activeRoute: string;
  onNavigate: (route: string) => void;
}

export function ChatWorkspace({ activeRoute, onNavigate }: ChatWorkspaceProps) {
  const chatId = extractChatIdFromRoute(activeRoute);
  const handleThreadCreated = useCallback(
    (newChatId: string) => onNavigate(`/chat/${newChatId}`),
    [onNavigate],
  );
  const {
    thread,
    activeModel,
    commands,
    statuses,
    widgets,
    notifications,
    queue,
    contextUsage,
    pendingPrompt,
    draftThinkingLevel,
    loading,
    streaming,
    error,
    sendMessage,
    steerMessage,
    followUpMessage,
    clearQueue,
    stopStreaming,
    updateConfig,
    respondToUiPrompt,
    dismissNotification,
  } = useChatSession(chatId, handleThreadCreated);

  const lastMessage = thread?.messages[thread.messages.length - 1];
  const {
    scrollRef,
    isPinned,
    scrollToBottom,
    onScroll,
    onWheel,
    onTouchStart,
    onTouchMove,
  } = useAutoScroll({
    resetKey: chatId,
    followDeps: [
      thread?.id,
      thread?.messages.length,
      lastMessage?.id,
      lastMessage?.content,
      lastMessage?.steps,
      lastMessage?.blocks,
    ],
  });

  const handleChangeWorkspace = useCallback(
    (workspacePath: string) => updateConfig({ workspacePath }),
    [updateConfig],
  );

  const handleChangeThinking = useCallback(
    (thinkingLevel: PiThinkingLevel) => updateConfig({ thinkingLevel }),
    [updateConfig],
  );

  const handleOpenModels = useCallback(() => onNavigate('/models'), [onNavigate]);

  const handleSend = useCallback(
    (content: string) => {
      scrollToBottom();
      return sendMessage(content);
    },
    [scrollToBottom, sendMessage],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ChatControlBar
        workspacePath={thread?.workspacePath ?? ''}
        thinkingLevel={thread?.thinkingLevel ?? draftThinkingLevel}
        activeModel={activeModel}
        contextUsage={contextUsage}
        disabled={streaming || (loading && !thread)}
        onChangeWorkspace={handleChangeWorkspace}
        onChangeThinking={handleChangeThinking}
        onOpenModels={handleOpenModels}
      />

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={onScroll}
          onWheel={onWheel}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          className="h-full overflow-y-auto px-4 sm:px-6 pt-5"
        >
          {loading && !thread ? (
            <div className="mx-auto max-w-3xl py-10 text-sm text-ink-muted">Loading conversation...</div>
          ) : (
            <MessageThread
              messages={thread?.messages ?? []}
              suppressAutoCollapse={!isPinned}
            />
          )}
          {error && (
            <div
              role="alert"
              className="mx-auto mt-3 max-w-3xl rounded-xl border border-danger/30 bg-danger-tint px-4 py-2.5 text-xs text-danger"
            >
              {error}
            </div>
          )}
        </div>

        {!isPinned && (
          <button
            type="button"
            onClick={scrollToBottom}
            aria-label="Jump to bottom"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-2 rounded-full border border-border-default bg-elevated/95 px-3.5 py-2 font-mono text-[11px] font-medium text-ink-primary shadow-lg backdrop-blur-md hover:border-border-strong hover:bg-surface transition-colors cursor-pointer"
          >
            {streaming && (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-stream animate-pulse"
              />
            )}
            <ArrowDown className="h-3.5 w-3.5 text-accent" />
            <span>Jump to bottom</span>
          </button>
        )}
      </div>

      <div className="px-3 sm:px-6">
        <PiStatusStrip
          statuses={statuses}
          widgets={widgets}
          notifications={notifications}
          onDismissNotification={dismissNotification}
        />
        {pendingPrompt && (
          <PiUiPromptCard prompt={pendingPrompt} onRespond={respondToUiPrompt} />
        )}
      </div>

      <ChatComposer
        streaming={streaming}
        disabled={loading && !thread}
        commands={commands}
        queue={queue}
        onSend={handleSend}
        onSteer={steerMessage}
        onFollowUp={followUpMessage}
        onClearQueue={clearQueue}
        onStop={stopStreaming}
      />
    </div>
  );
}

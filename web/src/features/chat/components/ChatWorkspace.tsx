import { useCallback, useEffect, useRef } from 'react';
import type { PiThinkingLevel } from '@/core/domain/pi';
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

  const scrollRef = useRef<HTMLDivElement>(null);
  const isPinnedToBottomRef = useRef(true);
  const scrollRafRef = useRef<number | null>(null);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    isPinnedToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, []);

  useEffect(() => {
    isPinnedToBottomRef.current = true;
  }, [chatId]);

  const lastMessage = thread?.messages[thread.messages.length - 1];

  useEffect(() => {
    if (!isPinnedToBottomRef.current) return;
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = scrollRef.current;
      if (!container || !isPinnedToBottomRef.current) return;
      container.scrollTop = container.scrollHeight;
    });
  }, [thread?.messages.length, lastMessage?.content, lastMessage?.steps]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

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
      isPinnedToBottomRef.current = true;
      return sendMessage(content);
    },
    [sendMessage],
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

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 sm:px-6 pt-5">
        {loading && !thread ? (
          <div className="mx-auto max-w-3xl py-10 text-sm text-ink-muted">Loading conversation...</div>
        ) : (
          <MessageThread messages={thread?.messages ?? []} />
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

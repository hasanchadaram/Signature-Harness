import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useChatReader,
  useChatStream,
  useChatWriter,
  useModelLifecycle,
} from '@/core/container/AppServicesContext';
import type {
  ChatConfigUpdate,
  ChatMessage,
  ChatStreamEvent,
  ChatThread,
  ContextUsage,
  PiUiPrompt,
  PiUiPromptResponse,
} from '@/core/domain/chat';
import type { ActiveModelStatus } from '@/core/domain/models';
import type {
  PiQueueState,
  PiSlashCommand,
  PiStatusEntry,
  PiThinkingLevel,
  PiWidgetEntry,
} from '@/core/domain/pi';
import { notifyChatsChanged, subscribeChatsChanged } from '@/features/chat/chatEvents';
import type { PiNotificationItem } from '@/features/chat/components/PiStatusStrip';
import {
  applyMessageEvents,
  createFrameEventCoalescer,
  type FrameEventCoalescer,
} from '@/features/chat/utils/streamBatcher';

export interface UseChatSessionResult {
  thread: ChatThread | null;
  activeModel: ActiveModelStatus;
  commands: PiSlashCommand[];
  statuses: PiStatusEntry[];
  widgets: PiWidgetEntry[];
  notifications: PiNotificationItem[];
  queue: PiQueueState;
  contextUsage: ContextUsage | null;
  pendingPrompt: PiUiPrompt | null;
  draftThinkingLevel: PiThinkingLevel;
  loading: boolean;
  streaming: boolean;
  error: string | null;
  sendMessage: (content: string) => Promise<void>;
  steerMessage: (content: string) => Promise<void>;
  followUpMessage: (content: string) => Promise<void>;
  clearQueue: () => Promise<void>;
  stopStreaming: () => void;
  updateConfig: (patch: ChatConfigUpdate) => Promise<void>;
  respondToUiPrompt: (response: PiUiPromptResponse) => Promise<void>;
  dismissNotification: (id: string) => void;
}

export function useChatSession(
  chatId: string | null,
  onThreadCreated?: (newChatId: string) => void,
): UseChatSessionResult {
  const chatReader = useChatReader();
  const chatWriter = useChatWriter();
  const chatStream = useChatStream();
  const modelLifecycle = useModelLifecycle();

  const [thread, setThread] = useState<ChatThread | null>(null);
  const [activeModel, setActiveModel] = useState<ActiveModelStatus>({
    state: 'unloaded',
    generation: 0,
  });
  const [commands, setCommands] = useState<PiSlashCommand[]>([]);
  const [statuses, setStatuses] = useState<PiStatusEntry[]>([]);
  const [widgets, setWidgets] = useState<PiWidgetEntry[]>([]);
  const [notifications, setNotifications] = useState<PiNotificationItem[]>([]);
  const [queue, setQueue] = useState<PiQueueState>({ steering: [], followUp: [] });
  const [contextUsage, setContextUsage] = useState<ContextUsage | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PiUiPrompt | null>(null);
  const [draftThinkingLevel, setDraftThinkingLevel] = useState<PiThinkingLevel>('low');
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const threadRef = useRef<ChatThread | null>(thread);
  threadRef.current = thread;
  const onThreadCreatedRef = useRef(onThreadCreated);
  onThreadCreatedRef.current = onThreadCreated;
  const loadSeqRef = useRef(0);
  const creatingChatIdRef = useRef<string | null>(null);
  const coalescerRef = useRef<FrameEventCoalescer | null>(null);

  useEffect(() => {
    let mounted = true;
    void modelLifecycle
      .getStatus()
      .then((res) => {
        if (mounted) setActiveModel(res.status);
      })
      .catch(() => {});
    const unsub = modelLifecycle.subscribeStatus((next) => {
      if (mounted) setActiveModel(next);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [modelLifecycle]);

  const loadThread = useCallback(
    async (id: string, seq: number) => {
      setLoading(true);
      setError(null);
      try {
        const [loaded, cmds, usage] = await Promise.all([
          chatReader.getChat(id),
          chatReader.listCommands(id).catch(() => []),
          chatReader.getContextUsage(id).catch(() => null),
        ]);
        if (loadSeqRef.current !== seq) return;
        setThread(loaded);
        setCommands(cmds);
        setContextUsage(usage);
      } catch (err) {
        if (loadSeqRef.current !== seq) return;
        setThread(null);
        setError(err instanceof Error ? err.message : 'Unable to load chat.');
      } finally {
        if (loadSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [chatReader],
  );

  useEffect(() => {
    if (chatId && creatingChatIdRef.current === chatId) {
      creatingChatIdRef.current = null;
      return;
    }

    const seq = ++loadSeqRef.current;
    coalescerRef.current?.clear();
    abortRef.current?.abort();
    abortRef.current = null;
    streamingRef.current = false;
    setStreaming(false);
    setStatuses([]);
    setWidgets([]);
    setNotifications([]);
    setQueue({ steering: [], followUp: [] });
    setContextUsage(null);
    setPendingPrompt(null);

    if (!chatId) {
      setThread(null);
      setCommands([]);
      setError(null);
      setLoading(false);
      return;
    }
    void loadThread(chatId, seq);
  }, [chatId, loadThread]);

  useEffect(() => {
    if (!chatId) return;
    return subscribeChatsChanged(() => {
      if (!streamingRef.current) {
        const seq = loadSeqRef.current;
        void chatReader
          .getChat(chatId)
          .then((fresh) => {
            if (loadSeqRef.current === seq) setThread(fresh);
          })
          .catch(() => {});
      }
    });
  }, [chatId, chatReader]);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const flushStreamBatch = useCallback((events: ChatStreamEvent[]) => {
    const statusPatches = new Map<string, string | undefined>();
    const widgetPatches = new Map<
      string,
      { lines?: string[]; placement?: 'aboveEditor' | 'belowEditor' }
    >();
    const newNotifications: PiNotificationItem[] = [];
    let latestQueue: PiQueueState | null = null;
    let hasContextUpdate = false;
    let latestContextUsage: ContextUsage | null = null;
    let promptAction: { kind: 'set'; prompt: PiUiPrompt } | { kind: 'resolve'; promptId: string } | null =
      null;
    const messageEvents: ChatStreamEvent[] = [];

    for (const event of events) {
      switch (event.type) {
        case 'status_updated':
          statusPatches.set(event.key, event.text);
          break;
        case 'widget_updated':
          widgetPatches.set(event.key, { lines: event.lines, placement: event.placement });
          break;
        case 'notify':
          newNotifications.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            message: event.message,
            notifyType: event.notifyType,
          });
          break;
        case 'queue_updated':
          latestQueue = event.queue;
          break;
        case 'context_updated':
          hasContextUpdate = true;
          latestContextUsage = event.usage;
          break;
        case 'ui_prompt':
          promptAction = { kind: 'set', prompt: event.prompt };
          break;
        case 'ui_prompt_resolved':
          if (promptAction?.kind === 'set' && promptAction.prompt.id === event.promptId) {
            promptAction = null;
          } else {
            promptAction = { kind: 'resolve', promptId: event.promptId };
          }
          break;
        default:
          messageEvents.push(event);
          break;
      }
    }

    if (statusPatches.size > 0) {
      setStatuses((prev) => {
        let changed = false;
        const next = prev.filter((item) => {
          if (!statusPatches.has(item.key)) return true;
          changed = true;
          return false;
        });
        for (const [key, text] of statusPatches) {
          if (text !== undefined) {
            next.push({ key, text });
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    if (widgetPatches.size > 0) {
      setWidgets((prev) => {
        const next = prev.filter((item) => !widgetPatches.has(item.key));
        for (const [key, patch] of widgetPatches) {
          if (patch.lines !== undefined) {
            next.push({ key, lines: patch.lines, placement: patch.placement });
          }
        }
        return next;
      });
    }

    if (newNotifications.length > 0) {
      setNotifications((prev) => [...prev, ...newNotifications]);
    }

    if (latestQueue) {
      setQueue(latestQueue);
    }

    if (hasContextUpdate) {
      setContextUsage((prev) => {
        if (
          prev?.tokens === latestContextUsage?.tokens &&
          prev?.contextWindow === latestContextUsage?.contextWindow &&
          prev?.percent === latestContextUsage?.percent
        ) {
          return prev;
        }
        return latestContextUsage;
      });
    }

    if (promptAction) {
      if (promptAction.kind === 'set') {
        const nextPrompt = promptAction.prompt;
        setPendingPrompt(nextPrompt);
      } else {
        const resolvedId = promptAction.promptId;
        setPendingPrompt((prev) => (prev?.id === resolvedId ? null : prev));
      }
    }

    if (messageEvents.length > 0) {
      setThread((prev) => (prev ? applyMessageEvents(prev, messageEvents) : prev));
    }
  }, []);

  if (!coalescerRef.current) {
    coalescerRef.current = createFrameEventCoalescer(flushStreamBatch);
  }

  useEffect(() => {
    return () => {
      coalescerRef.current?.clear();
    };
  }, []);

  const handleStreamEvent = useCallback((event: ChatStreamEvent) => {
    coalescerRef.current?.enqueue(event);
  }, []);

  const sendMessage = useCallback(
    async (rawContent: string) => {
      const content = rawContent.trim();
      if (!content || streamingRef.current) return;

      setError(null);
      let activeId = chatId;
      let activeThread = threadRef.current;

      if (!activeId) {
        let created = await chatWriter.createChat();
        if (draftThinkingLevel !== created.thinkingLevel) {
          created = await chatWriter.updateChat(created.id, {
            thinkingLevel: draftThinkingLevel,
          });
        }
        activeId = created.id;
        activeThread = created;
        creatingChatIdRef.current = created.id;
        setThread(created);
        onThreadCreatedRef.current?.(created.id);
        notifyChatsChanged();
      } else if (!activeThread) {
        activeThread = await chatReader.getChat(activeId);
      }

      const optimisticUser: ChatMessage = {
        id: `local-${Date.now()}`,
        role: 'user',
        content,
        createdAt: new Date().toISOString(),
      };
      setThread((prev) => {
        const base = prev && prev.id === activeId ? prev : activeThread!;
        return {
          ...base,
          messages: [...base.messages, optimisticUser],
        };
      });

      const controller = new AbortController();
      abortRef.current = controller;
      streamingRef.current = true;
      setStreaming(true);

      try {
        await chatStream.sendMessage(activeId, content, {
          signal: controller.signal,
          onEvent: handleStreamEvent,
        });
        coalescerRef.current?.flush();
        const fresh = await chatReader.getChat(activeId);
        setThread(fresh);
        notifyChatsChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to send message.');
      } finally {
        coalescerRef.current?.clear();
        streamingRef.current = false;
        setStreaming(false);
        setPendingPrompt(null);
        setQueue({ steering: [], followUp: [] });
        abortRef.current = null;
      }
    },
    [
      chatId,
      draftThinkingLevel,
      chatReader,
      chatWriter,
      chatStream,
      handleStreamEvent,
    ],
  );

  const steerMessage = useCallback(
    async (rawContent: string) => {
      if (!chatId || !rawContent.trim()) return;
      await chatStream.steer(chatId, rawContent.trim());
    },
    [chatId, chatStream],
  );

  const followUpMessage = useCallback(
    async (rawContent: string) => {
      if (!chatId || !rawContent.trim()) return;
      await chatStream.followUp(chatId, rawContent.trim());
    },
    [chatId, chatStream],
  );

  const clearQueue = useCallback(async () => {
    if (!chatId) return;
    await chatStream.clearQueue(chatId);
    setQueue({ steering: [], followUp: [] });
  }, [chatId, chatStream]);

  const updateConfig = useCallback(
    async (patch: ChatConfigUpdate) => {
      if (!chatId) {
        if (patch.thinkingLevel) setDraftThinkingLevel(patch.thinkingLevel);
        return;
      }
      setError(null);
      try {
        const updated = await chatWriter.updateChat(chatId, patch);
        setThread(updated);
        notifyChatsChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update chat configuration.');
        throw err;
      }
    },
    [chatId, chatWriter],
  );

  const respondToUiPrompt = useCallback(
    async (response: PiUiPromptResponse) => {
      if (!chatId) return;
      await chatStream.respondToUiPrompt(chatId, response);
      setPendingPrompt((prev) => (prev?.id === response.promptId ? null : prev));
    },
    [chatId, chatStream],
  );

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((item) => item.id !== id));
  }, []);

  return {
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
  };
}

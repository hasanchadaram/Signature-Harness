import { useCallback, useEffect, useState } from 'react';
import type { ChatSummary, ChatThread } from '@/core/domain/chat';
import { useChatReader, useChatWriter } from '@/core/container/AppServicesContext';
import { notifyChatsChanged, subscribeChatsChanged } from '@/features/chat/chatEvents';

export interface UseChatListResult {
  chats: ChatSummary[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  createChat: (title?: string) => Promise<ChatThread>;
  renameChat: (id: string, title: string) => Promise<ChatSummary>;
  deleteChat: (id: string) => Promise<void>;
}

export function useChatList(): UseChatListResult {
  const chatReader = useChatReader();
  const chatWriter = useChatWriter();
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const list = await chatReader.listChats();
      setChats(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chats.');
    } finally {
      setLoading(false);
    }
  }, [chatReader]);

  useEffect(() => {
    void refresh();
    return subscribeChatsChanged(() => {
      void refresh();
    });
  }, [refresh]);

  const createChat = useCallback(
    async (title?: string) => {
      const created = await chatWriter.createChat(title);
      await refresh();
      notifyChatsChanged();
      return created;
    },
    [chatWriter, refresh],
  );

  const renameChat = useCallback(
    async (id: string, title: string) => {
      const updated = await chatWriter.renameChat(id, title);
      await refresh();
      notifyChatsChanged();
      return updated;
    },
    [chatWriter, refresh],
  );

  const deleteChat = useCallback(
    async (id: string) => {
      await chatWriter.deleteChat(id);
      await refresh();
      notifyChatsChanged();
    },
    [chatWriter, refresh],
  );

  return { chats, loading, error, refresh, createChat, renameChat, deleteChat };
}

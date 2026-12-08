import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { instagramApi } from '@/api/instagram.api';

export const instagramKeys = {
  all: ['instagram'] as const,
  dialogs: ['instagram', 'dialogs'] as const,
  unreadCount: ['instagram', 'unreadCount'] as const,
  dialog: (igUserId: string) => ['instagram', 'dialog', igUserId] as const,
  notifications: ['instagram', 'notifications'] as const,
  aiSettings: ['instagram', 'aiSettings'] as const,
};

/** Сообщения приходят вебхуком — открытая страница обновляется сама */
export const useInstagramDialogs = () => useQuery({
  queryKey: instagramKeys.dialogs,
  queryFn: instagramApi.dialogs,
  refetchInterval: 15 * 1000,
  meta: { errorTitle: 'Не удалось загрузить диалоги' },
});

export const useInstagramDialog = (igUserId: string | null) => useQuery({
  queryKey: instagramKeys.dialog(igUserId ?? ''),
  queryFn: () => instagramApi.dialog(igUserId!),
  enabled: !!igUserId,
  refetchInterval: 5 * 1000,
  meta: { errorTitle: 'Не удалось загрузить диалог' },
});

/** Диалоги с непрочитанными — бейдж в меню. enabled: false — роль без раздела */
export const useInstagramUnreadCount = (enabled = true) => useQuery({
  queryKey: instagramKeys.unreadCount,
  queryFn: instagramApi.unreadCount,
  enabled,
  staleTime: 30 * 1000,
  refetchInterval: 60 * 1000,
  meta: { silent: true },
});

/** Выключены ли у своего аккаунта уведомления из Instagram. enabled: false — роль без раздела */
export const useInstagramNotifications = (enabled = true) => useQuery({
  queryKey: instagramKeys.notifications,
  queryFn: instagramApi.notifications,
  enabled,
  staleTime: 5 * 60 * 1000,
  meta: { silent: true },
});

export const useAiReplySettings = (enabled = true) => useQuery({
  queryKey: instagramKeys.aiSettings,
  queryFn: instagramApi.aiSettings,
  enabled,
  meta: { errorTitle: 'Не удалось загрузить настройки нейросети' },
});

export function useInvalidateInstagram() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: instagramKeys.all }), [qc]);
}

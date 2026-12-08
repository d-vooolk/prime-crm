import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { bookingApi } from '@/api/booking.api';

export const bookingKeys = {
  all: ['booking'] as const,
  list: (status: 'pending' | 'handled') => ['booking', 'list', status] as const,
  pendingCount: ['booking', 'pendingCount'] as const,
  load: (days: number) => ['booking', 'load', days] as const,
  settings: ['booking', 'settings'] as const,
};

export const useBookingProposals = (status: 'pending' | 'handled') => useQuery({
  queryKey: bookingKeys.list(status),
  queryFn: () => bookingApi.list(status),
  // Предложения кладёт бот сам — открытая страница обновляется
  refetchInterval: 60 * 1000,
  meta: { errorTitle: 'Не удалось загрузить записи на согласование' },
});

/** Ждущие согласования — для бейджа в меню. enabled: false — роль без раздела */
export const useBookingPendingCount = (enabled = true) => useQuery({
  queryKey: bookingKeys.pendingCount,
  queryFn: bookingApi.pendingCount,
  enabled,
  staleTime: 30 * 1000,
  refetchInterval: 2 * 60 * 1000,
  meta: { silent: true },
});

export const useDayLoads = (days: number) => useQuery({
  queryKey: bookingKeys.load(days),
  queryFn: () => bookingApi.dayLoads(days),
  refetchInterval: 60 * 1000,
  meta: { errorTitle: 'Не удалось загрузить загрузку дней' },
});

export const useBookingSettings = () => useQuery({
  queryKey: bookingKeys.settings,
  queryFn: bookingApi.getSettings,
  meta: { errorTitle: 'Не удалось загрузить лимит дня' },
});

export function useInvalidateBooking() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: bookingKeys.all }), [qc]);
}

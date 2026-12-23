import { useCallback, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { CallsFilter, telephonyApi } from '@/api/telephony.api';
import { useNotify } from './useNotify';

const MIN = 60 * 1000;

export const telephonyKeys = {
  /** Всё, что меняется с каждым звонком (настройки и чёрный список — отдельно) */
  live: ['telephony', 'live'] as const,
  active: ['telephony', 'live', 'active'] as const,
  callbacks: ['telephony', 'live', 'callbacks'] as const,
  callbacksCount: ['telephony', 'live', 'callbacksCount'] as const,
  calls: (params: object) => ['telephony', 'live', 'calls', params] as const,
  analytics: (from: string, to: string) => ['telephony', 'analytics', from, to] as const,
  myLine: ['telephony', 'myLine'] as const,
  blacklist: ['telephony', 'blacklist'] as const,
  settings: ['telephony', 'settings'] as const,
  directory: ['telephony', 'directory'] as const,
};

// Обновления приходят событиями (useInstagramLive), опрос — запасной
export const useActiveCalls = (enabled: boolean) => useQuery({
  queryKey: telephonyKeys.active,
  queryFn: telephonyApi.active,
  enabled,
  refetchInterval: MIN,
  meta: { silent: true },
});

export const useCallbacks = () => useQuery({
  queryKey: telephonyKeys.callbacks,
  queryFn: telephonyApi.callbacks,
  refetchInterval: 2 * MIN,
  meta: { silent: true },
});

export const useCallbacksCount = (enabled: boolean) => useQuery({
  queryKey: telephonyKeys.callbacksCount,
  queryFn: telephonyApi.callbacksCount,
  enabled,
  refetchInterval: 2 * MIN,
  meta: { silent: true },
});

export const useCalls = (params: { page: number; pageSize: number; type?: CallsFilter; search?: string; phone?: string }, enabled = true) => useQuery({
  queryKey: telephonyKeys.calls(params),
  queryFn: () => telephonyApi.calls(params),
  enabled,
  placeholderData: keepPreviousData,
  meta: { silent: true },
});

export const useCallsAnalytics = (from: string, to: string) => useQuery({
  queryKey: telephonyKeys.analytics(from, to),
  queryFn: () => telephonyApi.analytics(from, to),
  placeholderData: keepPreviousData,
  meta: { silent: true },
});

export const useMyLine = (enabled = true) => useQuery({
  queryKey: telephonyKeys.myLine, queryFn: telephonyApi.myLine, enabled, meta: { silent: true },
});

export const useBlacklist = () => useQuery({
  queryKey: telephonyKeys.blacklist, queryFn: telephonyApi.blacklist, meta: { silent: true },
});

export const useTelephonySettings = () => useQuery({
  queryKey: telephonyKeys.settings, queryFn: telephonyApi.settings, meta: { silent: true },
});

/** Логины и номера из АТС; retry нет — «неверный ключ» повтором не лечится */
export const useTelephonyDirectory = (enabled: boolean) => useQuery({
  queryKey: telephonyKeys.directory, queryFn: telephonyApi.directory, enabled, retry: false, meta: { silent: true },
});

/** Звонок через АТС: сначала зазвонит телефон сотрудника, потом АТС соединит с клиентом */
export function useMakeCall() {
  const notify = useNotify();
  const [calling, setCalling] = useState(false);
  const call = useCallback(async (phone: string) => {
    setCalling(true);
    try {
      await telephonyApi.makeCall(phone);
      notify.toast.success('Сейчас зазвонит ваш телефон — снимите трубку, АТС соединит с клиентом', 5);
    } catch (e) {
      notify.error(e, 'Не удалось позвонить');
    } finally {
      setCalling(false);
    }
  }, [notify]);
  return { call, calling };
}

export function useInvalidateCalls() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: telephonyKeys.live }), [qc]);
}

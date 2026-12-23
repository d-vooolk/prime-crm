import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/authStore';
import { parseSse } from '@/utils/sse';
import { instagramKeys } from './useInstagram';
import { bookingKeys } from './useBooking';
import { telephonyKeys } from './useTelephony';
import { authApi } from '@/api/auth.api';

const RETRY_MIN_MS = 2_000;
const RETRY_MAX_MS = 30_000;
/** Столько в фоне — соединение могло тихо умереть (iPhone), при возврате открываем новое */
const HIDDEN_RECONNECT_MS = 5_000;

/**
 * Мгновенное обновление «Директа», «Согласования» и звонков: сервер присылает событие (server/src/utils/liveEvents.ts),
 * как только в диалоге или в записях на согласование что-то изменилось, — списки, диалог и счётчики в меню
 * перечитываются сразу, а не по опросу.
 * fetch, а не EventSource: нужен заголовок Authorization. Обрыв — переподключение с паузой; после
 * переподключения всё перечитывается (события за время обрыва потеряны). Опрос остаётся запасным
 */
export function useInstagramLive(enabled: boolean) {
  const qc = useQueryClient();
  const token = useAuthStore(s => s.token);

  useEffect(() => {
    if (!enabled || !token) return;
    let stopped = false;
    let controller: AbortController | null = null;
    let wake: (() => void) | null = null;
    let retryMs = RETRY_MIN_MS;
    let skipWait = false;
    let hiddenAt: number | null = null;

    /** АТС включили или выключили — меню и кнопки зависят от пользователя */
    const refreshUser = () => authApi.me()
      .then(user => { if (!stopped && useAuthStore.getState().token === token) useAuthStore.getState().setUser(user); })
      // Намеренно молча: останется сохранённый пользователь
      .catch(() => undefined);

    const refreshAll = () => {
      void refreshUser();
      qc.invalidateQueries({ queryKey: telephonyKeys.live });
      qc.invalidateQueries({ queryKey: instagramKeys.dialogs });
      qc.invalidateQueries({ queryKey: instagramKeys.unreadCount });
      qc.invalidateQueries({ queryKey: ['instagram', 'dialog'] });
      qc.invalidateQueries({ queryKey: bookingKeys.all });
    };

    const onEvent = (raw: string) => {
      try {
        const event = JSON.parse(raw) as { type?: string; igUserId?: string; saved?: boolean };
        if (event.type === 'booking') {
          qc.invalidateQueries({ queryKey: bookingKeys.all });
          return;
        }
        if (event.type === 'call') {
          // Пока звонок только идёт, меняется одна карточка; история и счётчик — когда он сохранён
          qc.invalidateQueries({ queryKey: event.saved ? telephonyKeys.live : telephonyKeys.active });
          return;
        }
        if (event.type === 'telephony') {
          void refreshUser();
          return;
        }
        if (event.type !== 'instagram' || !event.igUserId) return;
        qc.invalidateQueries({ queryKey: instagramKeys.dialogs });
        qc.invalidateQueries({ queryKey: instagramKeys.unreadCount });
        qc.invalidateQueries({ queryKey: instagramKeys.dialog(event.igUserId) });
      } catch {
        // Непонятное событие пропускаем
      }
    };

    /** Одно соединение: again — сервер закрыл по сроку (сразу заново), retry — сбой (после паузы), stop — нельзя */
    const connect = async (): Promise<'again' | 'retry' | 'stop'> => {
      controller = new AbortController();
      const res = await fetch('/api/instagram/events', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
        signal: controller.signal,
        cache: 'no-store',
      });
      // Нет прав или облегчённый режим — не долбим сервер
      if ([401, 403, 404].includes(res.status)) return 'stop';
      if (!res.ok || !res.body) return 'retry';
      retryMs = RETRY_MIN_MS;
      refreshAll();
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return 'again';
        const parsed = parseSse(buffer + decoder.decode(value, { stream: true }));
        buffer = parsed.rest;
        parsed.data.forEach(onEvent);
      }
    };

    const sleep = (ms: number) => new Promise<void>(resolve => {
      const timer = setTimeout(resolve, ms);
      wake = () => { clearTimeout(timer); resolve(); };
    });

    const loop = async () => {
      while (!stopped) {
        let result: 'again' | 'retry' | 'stop';
        try {
          result = await connect();
        } catch {
          result = 'retry';
        }
        if (stopped || result === 'stop') return;
        if (result === 'retry' && !skipWait) {
          await sleep(retryMs);
          retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
        }
        skipWait = false;
      }
    };

    // Вернулись в приложение (телефон рвёт соединение в фоне) — переподключаемся сразу, без паузы
    const onVisible = () => {
      if (document.visibilityState !== 'visible') {
        hiddenAt = Date.now();
        return;
      }
      const longAway = hiddenAt !== null && Date.now() - hiddenAt > HIDDEN_RECONNECT_MS;
      hiddenAt = null;
      retryMs = RETRY_MIN_MS;
      skipWait = true;
      if (longAway) controller?.abort();
      wake?.();
    };
    document.addEventListener('visibilitychange', onVisible);
    loop();

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      controller?.abort();
      wake?.();
    };
  }, [enabled, token, qc]);
}

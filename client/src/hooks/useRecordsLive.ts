import { useEffect, useRef } from 'react';
import { useAuthStore } from '@/store/authStore';
import { parseSse } from '@/utils/sse';

const RETRY_MIN_MS = 2_000;
const RETRY_MAX_MS = 60_000;
/** Одно действие меняет запись несколько раз подряд (сохранение и закрытие) — перечитываем один раз */
const SETTLE_MS = 400;
/** Столько в фоне — соединение могло тихо умереть (iPhone), при возврате открываем новое */
const HIDDEN_RECONNECT_MS = 5_000;

const isRecordsEvent = (raw: string) => {
  try {
    return (JSON.parse(raw) as { type?: string }).type === 'records';
  } catch {
    return false;
  }
};

/**
 * Записи изменил кто-то ещё — вызвать callback. Сервер шлёт событие без данных (GET /api/records/events,
 * server/src/utils/liveEvents.ts), страница перечитывает своё обычным запросом. Обрыв — переподключение
 * с растущей паузой, после него тоже callback: события за время обрыва потеряны
 */
export function useRecordsLive(callback: () => void) {
  const token = useAuthStore(s => s.token);
  const callbackRef = useRef(callback);
  useEffect(() => { callbackRef.current = callback; });

  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let controller: AbortController | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    let retryMs = RETRY_MIN_MS;
    let connectedBefore = false;
    let hiddenAt: number | null = null;

    const notify = () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => callbackRef.current(), SETTLE_MS);
    };

    const connect = async () => {
      clearTimeout(retryTimer);
      controller?.abort();
      const current = new AbortController();
      controller = current;
      let delay = 0;
      try {
        const res = await fetch('/api/records/events', {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          signal: current.signal,
          cache: 'no-store',
        });
        if ([401, 403, 404].includes(res.status)) return;
        if (!res.ok || !res.body) throw new Error('поток не открылся');
        retryMs = RETRY_MIN_MS;
        // Первое подключение — страница и так только что загрузила данные
        if (connectedBefore) notify();
        connectedBefore = true;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break; // сервер закрыл по сроку — сразу открываем новый
          const parsed = parseSse(buffer + decoder.decode(value, { stream: true }));
          buffer = parsed.rest;
          if (parsed.data.some(isRecordsEvent)) notify();
        }
      } catch {
        delay = retryMs;
        retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
      }
      // Соединение заменили новым или ушли со страницы
      if (stopped || controller !== current) return;
      retryTimer = setTimeout(() => { void connect(); }, Math.max(delay, 500));
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible') {
        hiddenAt = Date.now();
        return;
      }
      const longAway = hiddenAt !== null && Date.now() - hiddenAt > HIDDEN_RECONNECT_MS;
      hiddenAt = null;
      if (longAway) {
        retryMs = RETRY_MIN_MS;
        void connect();
      }
    };

    document.addEventListener('visibilitychange', onVisible);
    void connect();
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      clearTimeout(retryTimer);
      clearTimeout(settleTimer);
      controller?.abort();
    };
  }, [token]);
}

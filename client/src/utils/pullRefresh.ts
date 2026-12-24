import { useEffect, useRef } from 'react';
import { pageRequests } from '@/api/http';
import { emitAppResume } from '@/hooks/useAppResume';

const MIN_MS = 600;
const MAX_MS = 15_000;
const POLL_MS = 150;

const listeners = new Set<() => void>();

const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

/**
 * Обновить открытую страницу: зависшие запросы обрываются и уходят заново, а данные перечитываются так же,
 * как при возврате в приложение. Выбранные вкладки, фильтры и введённый текст остаются.
 * Завершается, когда всё загрузилось
 */
export async function refreshPage(): Promise<void> {
  pageRequests.restartAll();
  emitAppResume();
  listeners.forEach(listener => listener());
  const started = Date.now();
  await wait(MIN_MS);
  while (pageRequests.pendingCount() > 0 && Date.now() - started < MAX_MS) await wait(POLL_MS);
}

/** Только на «потянули вниз» — для страниц, которым нельзя обновляться самим при возврате в приложение */
export function useOnPullRefresh(callback: () => void) {
  const callbackRef = useRef(callback);
  useEffect(() => { callbackRef.current = callback; });
  useEffect(() => {
    const listener = () => callbackRef.current();
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
}

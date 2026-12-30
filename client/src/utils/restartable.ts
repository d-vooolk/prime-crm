import type { AxiosAdapter, GenericAbortSignal } from 'axios';

/**
 * GET-запросы, которые можно оборвать и отправить заново незаметно для страницы: она ждёт тот же ответ
 * и ошибки не видит. Нужно, когда соединение зависло (потянули страницу вниз). Сохранения не трогаются:
 * оборванное могло уже выполниться на сервере.
 */
export function createRestartable(send: AxiosAdapter) {
  const pending = new Set<() => void>();
  let saving = 0;

  const adapter: AxiosAdapter = async (config) => {
    if ((config.method ?? 'get').toLowerCase() !== 'get') {
      saving++;
      try {
        return await send(config);
      } finally {
        saving--;
      }
    }
    const outer = config.signal as GenericAbortSignal | undefined;
    for (;;) {
      const attempt = new AbortController();
      let restarted = false;
      const restart = () => { restarted = true; attempt.abort(); };
      const cancel = () => attempt.abort();
      if (outer?.aborted) cancel();
      outer?.addEventListener?.('abort', cancel);
      pending.add(restart);
      try {
        return await send({ ...config, signal: attempt.signal });
      } catch (e) {
        // Страница сама отменила запрос или он упал — это не наш обрыв
        if (!restarted || outer?.aborted) throw e;
      } finally {
        pending.delete(restart);
        outer?.removeEventListener?.('abort', cancel);
      }
    }
  };

  return {
    adapter,
    /** Оборвать всё, что в пути, и отправить заново */
    restartAll: () => [...pending].forEach(restart => restart()),
    pendingCount: () => pending.size,
    /** Сохранение или загрузка файла ещё в пути */
    isSaving: () => saving > 0,
  };
}

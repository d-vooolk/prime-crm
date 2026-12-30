import { describe, expect, it, vi } from 'vitest';
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { createRestartable } from './restartable';

const config = (patch: Partial<InternalAxiosRequestConfig> = {}) => ({ method: 'get', url: '/x', ...patch }) as InternalAxiosRequestConfig;
const response = { data: 'ok' } as AxiosResponse;

/** Первая отправка висит, пока её не оборвут, следующие отвечают сразу */
const hangingOnce = () => {
  let calls = 0;
  return vi.fn<AxiosAdapter>(c => (++calls > 1
    ? Promise.resolve(response)
    : new Promise((_, reject) => { c.signal!.addEventListener!('abort', () => reject(new Error('оборван'))); })));
};

describe('createRestartable', () => {
  it('зависший запрос уходит заново, страница получает ответ', async () => {
    const send = hangingOnce();
    const r = createRestartable(send);
    const result = r.adapter(config());
    expect(r.pendingCount()).toBe(1);
    r.restartAll();
    await expect(result).resolves.toBe(response);
    expect(send).toHaveBeenCalledTimes(2);
    expect(r.pendingCount()).toBe(0);
  });

  it('страница сама отменила — не повторяем', async () => {
    const send = hangingOnce();
    const r = createRestartable(send);
    const page = new AbortController();
    const result = r.adapter(config({ signal: page.signal }));
    page.abort();
    await expect(result).rejects.toThrow('оборван');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('сохранение не обрывается', async () => {
    const send = hangingOnce();
    const r = createRestartable(send);
    void r.adapter(config({ method: 'post', signal: new AbortController().signal }));
    expect(r.pendingCount()).toBe(0);
    r.restartAll();
    expect(send).toHaveBeenCalledTimes(1);
    expect(r.isSaving()).toBe(true);
  });

  it('сохранение закончилось, в том числе ошибкой, — больше не в пути', async () => {
    const r = createRestartable(() => Promise.reject(new Error('500')));
    await expect(r.adapter(config({ method: 'post' }))).rejects.toThrow('500');
    expect(r.isSaving()).toBe(false);
  });

  it('обычная ошибка доходит до страницы', async () => {
    const r = createRestartable(() => Promise.reject(new Error('500')));
    await expect(r.adapter(config())).rejects.toThrow('500');
  });
});

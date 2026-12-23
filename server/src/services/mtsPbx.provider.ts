import { AppError } from '../middleware/errorHandler';
import { isSafeRecordUrl } from './telephony.logic';

/** REST API виртуальной АТС МТС: https://<адрес АТС>/crmapi/v1, ключ — в заголовке X-API-KEY */

const TIMEOUT_MS = 12_000;
const RECORD_TIMEOUT_MS = 60_000;
const MAX_RECORD_BYTES = 60 * 1024 * 1024;

export interface PbxAccess { domain: string; apiKey: string }

export interface PbxUser { login: string; name?: string; ext?: string; position?: string }

export interface PbxNumber {
  telnum: string;
  name?: string;
  type?: string;
  disabled?: boolean;
  custom_routes?: PbxRoute[] | Record<string, PbxRoute>;
}
export interface PbxRoute {
  id: string;
  name?: string;
  calendar_schedule?: { id: string; start: string; end: string }[];
}

export interface PbxHistoryCall {
  uid: string;
  type?: string;
  status?: string;
  client?: string;
  diversion?: string;
  user?: string;
  user_name?: string;
  group_name?: string;
  start?: string;
  wait?: number | string;
  duration?: number | string;
  record?: string;
  rating?: number | string | null;
}

export interface PbxBlocked { telnum: string; comment?: string; week?: number; year?: number }

/** Понятная причина вместо кода ответа */
function errorText(status: number, body: string): string {
  if (/switched off|disabled/i.test(body)) return 'Доступ к API выключен в кабинете АТС';
  if (status === 401) return 'АТС не приняла ключ — проверьте «Ключ для авторизации в АТС»';
  if (status === 403) return 'У ключа нет прав на это действие в АТС';
  if (status === 404) return 'АТС не нашла запрошенное — проверьте адрес и логин';
  if (status === 400) return `АТС не приняла запрос: ${body.slice(0, 200)}`;
  return `АТС ответила ошибкой ${status}`;
}

async function request<T>(
  access: PbxAccess,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  { query, body }: { query?: Record<string, string | number | string[]>; body?: unknown } = {},
): Promise<T> {
  const url = new URL(`https://${access.domain}/crmapi/v1${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, String(v));
  }
  let res: globalThis.Response;
  let text: string;
  try {
    res = await fetch(url, {
      method,
      headers: { 'X-API-KEY': access.apiKey, Accept: 'application/json', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // Ключ в заголовке не должен уйти на другой адрес
      redirect: 'error',
    });
    text = await res.text();
  } catch {
    throw new AppError('АТС не отвечает — проверьте адрес АТС', 502);
  }
  // 401 от АТС — не 401 нашего сервера: иначе CRM разлогинила бы пользователя
  if (!res.ok) throw new AppError(errorText(res.status, text), 502);
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AppError('АТС ответила непонятно — проверьте адрес АТС', 502);
  }
}

const enc = encodeURIComponent;
/** Список приходит то массивом, то { items } */
const items = <T>(data: T[] | { items?: T[] } | undefined): T[] => (Array.isArray(data) ? data : data?.items ?? []);

export const mtsPbx = {
  async users(a: PbxAccess) {
    return items(await request<PbxUser[] | { items?: PbxUser[] }>(a, 'GET', '/users', { query: { limit: 500 } }));
  },
  async numbers(a: PbxAccess) {
    return items(await request<PbxNumber[] | { items?: PbxNumber[] }>(a, 'GET', '/telnums', { query: { limit: 500 } }));
  },
  number(a: PbxAccess, telnum: string) {
    return request<PbxNumber>(a, 'GET', `/telnums/${enc(telnum)}`);
  },
  async history(a: PbxAccess, start: string, end: string) {
    return items(await request<PbxHistoryCall[] | { items?: PbxHistoryCall[] }>(a, 'GET', '/history/json', { query: { start, end, type: 'all' } }));
  },
  makeCall(a: PbxAccess, user: string, phone: string) {
    return request<{ callid?: string }>(a, 'POST', '/makecall', { body: { user, phone, show_phone: true } });
  },
  /** state: true — сотрудник принимает звонки */
  async receiving(a: PbxAccess, login: string) {
    return (await request<{ state?: boolean }>(a, 'GET', `/users/${enc(login)}/dnd`))?.state ?? true;
  },
  async setReceiving(a: PbxAccess, login: string, on: boolean) {
    await request(a, on ? 'POST' : 'DELETE', `/users/${enc(login)}/dnd`);
  },
  async blacklist(a: PbxAccess) {
    return items(await request<PbxBlocked[] | { items?: PbxBlocked[] }>(a, 'GET', '/blacklist/telnums', { query: { with: 'statistics' } }));
  },
  async block(a: PbxAccess, telnum: string, comment: string) {
    await request(a, 'POST', '/blacklist/telnums', { body: [{ telnum, comment }] });
  },
  async unblock(a: PbxAccess, telnum: string) {
    await request(a, 'DELETE', '/blacklist/telnums', { query: { telnum } });
  },
  async addClosedDay(a: PbxAccess, telnum: string, routeId: string, day: string) {
    await request(a, 'POST', `/telnums/${enc(telnum)}/calendar-schedule`, {
      body: { route_id: routeId, start: `${day}T00:00:00`, end: `${day}T23:59:00` },
    });
  },
  async removeClosedDay(a: PbxAccess, telnum: string, id: string) {
    await request(a, 'DELETE', `/telnums/${enc(telnum)}/calendar-schedule/${enc(id)}`);
  },

  /** Запись разговора. Перенаправления проверяются по одному, ключ уходит только на адрес самой АТС */
  async recording(a: PbxAccess, link: string): Promise<{ data: Buffer; type: string }> {
    let url = link;
    for (let hop = 0; hop < 4; hop += 1) {
      if (!isSafeRecordUrl(url)) throw new AppError('Некорректная ссылка на запись', 502);
      let res: globalThis.Response;
      try {
        res = await fetch(url, {
          headers: new URL(url).hostname === a.domain ? { 'X-API-KEY': a.apiKey } : {},
          signal: AbortSignal.timeout(RECORD_TIMEOUT_MS),
          redirect: 'manual',
        });
      } catch {
        throw new AppError('АТС не отдаёт запись, попробуйте позже', 502);
      }
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (next) { url = new URL(next, url).toString(); continue; }
      if (res.status === 404 || res.status === 410) throw new AppError('Записи больше нет в АТС', 404);
      if (!res.ok) throw new AppError(`АТС не отдала запись (${res.status})`, 502);
      if (Number(res.headers.get('content-length') ?? 0) > MAX_RECORD_BYTES) throw new AppError('Запись слишком большая', 502);
      let data: Buffer;
      try {
        data = Buffer.from(await res.arrayBuffer());
      } catch {
        throw new AppError('Запись не загрузилась, попробуйте ещё раз', 502);
      }
      const type = (res.headers.get('content-type') ?? '').split(';')[0];
      if (!data.length || /^(text|application\/json)/.test(type)) throw new AppError('Запись ещё не готова', 404);
      // Тип — только из известных звуковых: содержимое чужого сервера не должно открыться страницей
      return { data, type: /wav/.test(type) || data.subarray(0, 4).toString('latin1') === 'RIFF' ? 'audio/wav' : 'audio/mpeg' };
    }
    throw new AppError('АТС не отдала запись', 502);
  },
};

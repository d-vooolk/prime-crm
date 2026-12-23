import type { CallDirection, CallStatus } from '@prisma/client';

/** Виртуальная АТС МТС — чистая логика (services/telephony.service.ts) */

/**
 * Номер → только цифры с кодом страны (375291234567). Белорусский без кода дополняется.
 * Скрытый или короткий (внутренний) номер — пустая строка
 */
export function normalizeCallPhone(raw: string | null | undefined): string {
  let digits = (raw ?? '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('80')) digits = `375${digits.slice(2)}`;
  else if (digits.length === 9) digits = `375${digits}`;
  return digits.length >= 7 ? digits : '';
}

/** Цифры для поиска по части номера: в CRM номера с 375, а вводят и «8029…», и «029…» */
export const searchPhoneDigits = (raw: string) => raw.replace(/\D/g, '').replace(/^80(?=\d{2})|^0/, '');

/** Время от АТС: «20170703T121110Z» (UTC) или ISO. Непонятное — null */
export function parsePbxTime(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/.exec(raw);
  const date = m
    ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]))
    : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Дата → «20170703T121110Z» для запросов истории */
export const toPbxTime = (date: Date) => `${date.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;

const STATUSES: Record<string, CallStatus> = {
  success: 'SUCCESS',
  missed: 'MISSED',
  cancel: 'CANCEL',
  busy: 'BUSY',
  notavailable: 'NOT_AVAILABLE',
  notallowed: 'NOT_ALLOWED',
  notfound: 'NOT_FOUND',
};

/** Статус из вебхука («Success», «missed», «NotAvailable») или истории. Незнакомый — «не состоялся» */
export const normalizeCallStatus = (raw: string | null | undefined): CallStatus =>
  STATUSES[(raw ?? '').toLowerCase().replace(/[^a-z]/g, '')] ?? 'MISSED';

/** Адрес АТС из того, что вставили: «https://company.vats.mts.by/crmapi/v1» → «company.vats.mts.by» */
export function normalizeDomain(raw: string): string | null {
  const host = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '');
  return /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host) ? host : null;
}

/**
 * Можно ли скачивать запись по этой ссылке: только https и обычное доменное имя — ссылка приходит
 * снаружи и не должна водить сервер по внутренней сети
 */
export function isSafeRecordUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && normalizeDomain(url.hostname) !== null
      && !/\.(local|internal|localhost)$/.test(url.hostname);
  } catch {
    return false;
  }
}

/** Ключ наружу — только последние символы */
export const maskSecret = (secret: string | null | undefined) => (secret ? `••••${secret.slice(-4)}` : '');

// ─── «Перезвонить» ──────────────────────────────────

export interface CallbackCall {
  phone: string;
  direction: CallDirection;
  status: CallStatus;
  startedAt: Date;
  handledAt: Date | null;
}

export interface Callback {
  phone: string;
  /** Сколько раз не дозвонился и когда в последний */
  missedCount: number;
  lastMissedAt: Date;
  /** Наши попытки перезвонить после первого пропущенного, на которые не ответили */
  attempts: number;
}

/**
 * Кому перезвонить: клиент — одна строка, сколько бы раз ни звонил. Закрывается сама после любого
 * состоявшегося разговора с этим номером или кнопкой «Разобрано». Новые сверху
 */
export function callbackList(calls: CallbackCall[]): Callback[] {
  const open = new Map<string, Callback>();
  for (const c of [...calls].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    // Скрытому номеру не перезвонить
    if (!c.phone) continue;
    const current = open.get(c.phone);
    if (c.status === 'SUCCESS') {
      open.delete(c.phone);
    } else if (c.direction === 'OUT') {
      if (current) current.attempts += 1;
    } else if (c.handledAt) {
      open.delete(c.phone);
    } else if (current) {
      current.missedCount += 1;
      current.lastMissedAt = c.startedAt;
    } else {
      open.set(c.phone, { phone: c.phone, missedCount: 1, lastMissedAt: c.startedAt, attempts: 0 });
    }
  }
  return [...open.values()].sort((a, b) => b.lastMissedAt.getTime() - a.lastMissedAt.getTime());
}

// ─── Звонки прямо сейчас ────────────────────────────

export type CallEventType = 'INCOMING' | 'ACCEPTED' | 'COMPLETED' | 'CANCELLED' | 'OUTGOING' | 'TRANSFERRED';

export interface CallEvent {
  type: CallEventType;
  callId: string;
  phone: string;
  user: string;
  pbxNumber: string | null;
  direction: CallDirection;
}

export interface LiveCall {
  callId: string;
  phone: string;
  direction: CallDirection;
  pbxNumber: string | null;
  state: 'ringing' | 'talking';
  /** У кого сейчас звонит */
  ringing: string[];
  /** Кто разговаривает (у исходящего — кто звонит) */
  talker: string | null;
  startedAt: number;
}

/** Событие «завершён» могло потеряться — карточка не должна висеть вечно */
const RINGING_TTL_MS = 3 * 60_000;
const TALKING_TTL_MS = 2 * 60 * 60_000;

/**
 * Звонки, которые идут сейчас, — в памяти: сервер один, а после перезапуска потеряется только карточка.
 * Отдел звонит сразу у нескольких — это один звонок; «сброшен» у одного не значит, что звонок кончился
 */
export class LiveCalls {
  private calls = new Map<string, LiveCall>();

  apply(e: CallEvent, now = Date.now()): void {
    const call = this.calls.get(e.callId);
    // При переводе АТС может дать звонку новый id: с одного номера — одна карточка, а не две
    if (!call && e.phone && e.type !== 'COMPLETED' && e.type !== 'CANCELLED') {
      for (const [id, c] of this.calls) if (c.phone === e.phone) this.calls.delete(id);
    }
    const start = (): LiveCall => call ?? {
      callId: e.callId, phone: e.phone, direction: e.direction, pbxNumber: e.pbxNumber,
      state: 'ringing', ringing: [], talker: null, startedAt: now,
    };
    switch (e.type) {
      case 'INCOMING': {
        // Опоздавшее «звонит» после ответа карточку не возвращает
        if (call?.state === 'talking') return;
        const next = start();
        this.calls.set(e.callId, { ...next, ringing: [...new Set([...next.ringing, e.user])] });
        return;
      }
      case 'TRANSFERRED':
        // Перевели на другого: теперь звонит у него
        this.calls.set(e.callId, { ...start(), state: 'ringing', ringing: [e.user], talker: null, startedAt: now });
        return;
      case 'OUTGOING':
        this.calls.set(e.callId, { ...start(), direction: 'OUT', talker: e.user });
        return;
      case 'ACCEPTED':
        this.calls.set(e.callId, { ...start(), state: 'talking', ringing: [], talker: e.user, startedAt: now });
        return;
      case 'CANCELLED': {
        if (!call || (call.state === 'talking' && call.talker !== e.user)) return;
        const ringing = call.ringing.filter(u => u !== e.user);
        if (call.direction === 'IN' && call.state === 'ringing' && ringing.length) this.calls.set(e.callId, { ...call, ringing });
        else this.calls.delete(e.callId);
        return;
      }
      case 'COMPLETED':
        // После перевода «завершён» приходит и от первого сотрудника — разговор второго продолжается
        if (call?.state === 'talking' && call.talker !== e.user) return;
        // …и когда у второго телефон ещё только звонит
        if (call?.state === 'ringing' && call.ringing.length && !call.ringing.includes(e.user)) return;
        this.calls.delete(e.callId);
    }
  }

  /** Пришла история — звонок точно закончился */
  end(callId: string): boolean {
    return this.calls.delete(callId);
  }

  has(callId: string): boolean {
    return this.calls.has(callId);
  }

  /** Звонок уже в истории АТС, а событие «завершён» потерялось. Новый звонок с того же номера остаётся */
  endFinished(phone: string, endedAt: number): boolean {
    let ended = false;
    for (const [id, c] of this.calls) {
      if (phone && c.phone === phone && c.startedAt <= endedAt) ended = this.calls.delete(id) || ended;
    }
    return ended;
  }

  list(now = Date.now()): LiveCall[] {
    for (const [id, c] of this.calls) {
      if (now - c.startedAt > (c.state === 'talking' ? TALKING_TTL_MS : RINGING_TTL_MS)) this.calls.delete(id);
    }
    return [...this.calls.values()];
  }

  clear(): void {
    this.calls.clear();
  }
}

/**
 * Показать ли звонок этому человеку. login — его логин в АТС, mapped — логины, за которыми есть
 * сотрудник. Чей логин неизвестен (общий аппарат), — звонок видят все
 */
export function isCallVisible(call: LiveCall, login: string | null, mapped: ReadonlySet<string>): boolean {
  const users = call.talker !== null ? [call.talker] : call.ringing;
  if (users.some(u => !mapped.has(u))) return true;
  if (login) return users.includes(login);
  // Без своего логина — видит, пока звонит, но не чужой разговор
  return call.direction === 'IN' && call.state === 'ringing';
}

// ─── Аналитика ──────────────────────────────────────

export interface StatsCall {
  phone: string;
  direction: CallDirection;
  status: CallStatus;
  startedAt: Date;
  waitSec: number;
  durationSec: number;
  userLogin: string | null;
  userName: string | null;
  pbxNumber: string | null;
  rating: number | null;
}

const average = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function callStats(calls: StatsCall[]) {
  const incoming = calls.filter(c => c.direction === 'IN');
  const outgoing = calls.filter(c => c.direction === 'OUT');
  const answered = incoming.filter(c => c.status === 'SUCCESS');
  const ratings = calls.flatMap(c => (c.rating ? [c.rating] : []));

  const days = new Map<string, { date: string; answered: number; missed: number; outgoing: number }>();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, answered: 0, missed: 0 }));
  const staff = new Map<string, { name: string; incoming: number; outgoing: number; talkSec: number; ratings: number[] }>();
  const numbers = new Map<string, { number: string; answered: number; missed: number }>();

  for (const c of calls) {
    const ok = c.status === 'SUCCESS';
    const date = localDay(c.startedAt);
    const day = days.get(date) ?? { date, answered: 0, missed: 0, outgoing: 0 };
    days.set(date, day);
    if (c.direction === 'OUT') {
      day.outgoing += 1;
    } else {
      const key = ok ? 'answered' : 'missed';
      day[key] += 1;
      hours[c.startedAt.getHours()][key] += 1;
      if (c.pbxNumber) {
        const n = numbers.get(c.pbxNumber) ?? { number: c.pbxNumber, answered: 0, missed: 0 };
        n[key] += 1;
        numbers.set(c.pbxNumber, n);
      }
    }
    if (c.userLogin && ok) {
      const s = staff.get(c.userLogin) ?? { name: c.userName || c.userLogin, incoming: 0, outgoing: 0, talkSec: 0, ratings: [] };
      s[c.direction === 'IN' ? 'incoming' : 'outgoing'] += 1;
      s.talkSec += c.durationSec;
      if (c.rating) s.ratings.push(c.rating);
      staff.set(c.userLogin, s);
    }
  }

  return {
    incoming: incoming.length,
    answered: answered.length,
    missed: incoming.length - answered.length,
    outgoing: outgoing.length,
    outgoingAnswered: outgoing.filter(c => c.status === 'SUCCESS').length,
    avgWaitSec: Math.round(average(answered.map(c => c.waitSec))),
    avgTalkSec: Math.round(average(calls.filter(c => c.status === 'SUCCESS').map(c => c.durationSec))),
    avgRating: ratings.length ? Math.round(average(ratings) * 10) / 10 : null,
    byDay: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    byHour: hours,
    byStaff: [...staff.entries()]
      .map(([login, { ratings: r, ...s }]) => ({ login, ...s, avgRating: r.length ? Math.round(average(r) * 10) / 10 : null }))
      .sort((a, b) => b.incoming + b.outgoing - a.incoming - a.outgoing),
    byNumber: [...numbers.values()].sort((a, b) => b.answered + b.missed - a.answered - a.missed),
  };
}

/** Звонок привёл к записи, если она создана в течение недели после первого звонка */
const CONVERSION_DAYS = 7;

/** Сколько позвонивших (разных номеров) записались */
export function callConversion(
  calls: Pick<StatsCall, 'phone' | 'direction' | 'startedAt'>[],
  records: { phone: string; createdAt: Date }[],
) {
  const first = new Map<string, number>();
  for (const c of calls) {
    if (c.direction !== 'IN' || !c.phone) continue;
    first.set(c.phone, Math.min(first.get(c.phone) ?? Infinity, c.startedAt.getTime()));
  }
  const booked = new Set(records.filter(r => {
    const at = first.get(r.phone);
    const created = r.createdAt.getTime();
    return at !== undefined && created >= at && created <= at + CONVERSION_DAYS * 86_400_000;
  }).map(r => r.phone));
  return { callers: first.size, booked: booked.size };
}

// ─── Нерабочие дни → «особенные дни» номера ─────────

/** «ММ-ДД» (каждый год) и «ГГГГ-ММ-ДД» → даты на год вперёд, с сегодняшней */
export function upcomingClosedDays(closedDays: string[], now: Date): string[] {
  const from = localDay(now);
  const to = localDay(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()));
  const years = [now.getFullYear(), now.getFullYear() + 1];
  const dates = closedDays.flatMap(d => (/^\d{2}-\d{2}$/.test(d) ? years.map(y => `${y}-${d}`) : [d]));
  return [...new Set(dates)]
    // 29 февраля в невисокосный год
    .filter(d => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day).getDate() === day; })
    .filter(d => d >= from && d < to)
    .sort();
}

/** День особенного дня из ответа АТС: местное время как есть, с часовым поясом — переводится в местное */
export const pbxDay = (iso: string) => (/Z|[+-]\d{2}:?\d{2}$/.test(iso.slice(10)) ? localDay(new Date(iso)) : iso.slice(0, 10));

/** Что добавить и удалить. Удаляем только дни, которые добавила CRM (synced) и которые ещё впереди */
export function planClosedDays(
  desired: string[],
  existing: { id: string; start: string; end: string }[],
  synced: string[],
  now: Date,
) {
  const today = localDay(now);
  // День внутри чужого интервала («31 декабря — 7 января») уже нерабочий
  const covered = (d: string) => existing.some(e => pbxDay(e.start) <= d && d <= pbxDay(e.end));
  return {
    add: desired.filter(d => !covered(d)),
    remove: existing.filter(e => {
      const day = pbxDay(e.start);
      return day === pbxDay(e.end) && day >= today && synced.includes(day) && !desired.includes(day);
    }).map(e => e.id),
  };
}

// ─── Разбор разговора ───────────────────────────────

export interface CallAnalysis { summary: string; nextStep: string | null; transcript: string }

/** Ответ модели → разбор: JSON бывает обёрнут в ```json; без итога — null */
export function parseCallAnalysis(raw: string): CallAnalysis | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const data = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const summary = text(data.summary);
    if (!summary) return null;
    return { summary, nextStep: text(data.nextStep) || null, transcript: text(data.transcript) };
  } catch {
    return null;
  }
}

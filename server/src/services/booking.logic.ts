/**
 * Загрузка дней для записи ИИ-ботом: день занимают сумма работ записей (без товаров) и
 * предложения бота, которые ждут согласования. Лимит — Настройки записи (BookingSettings).
 */

export interface DayLoad {
  /** YYYY-MM-DD по местному времени сервера (Europe/Minsk) */
  date: string;
  load: number;
  limit: number;
  free: number;
}

/** Рабочие дни недели (getDay): понедельник–пятница */
export const WORK_DAYS = [1, 2, 3, 4, 5];

/** Нерабочий день в настройках: «ММ-ДД» — каждый год, «ГГГГ-ММ-ДД» — один раз */
export const CLOSED_DAY_RE = /^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Праздник или другой нерабочий день из настроек (date — YYYY-MM-DD) */
export function isClosedDay(date: string, closedDays: string[]): boolean {
  return closedDays.includes(date) || closedDays.includes(date.slice(5));
}

/** Мастерская работает: не выходной и не праздник */
export function isWorkingDay(date: string, closedDays: string[]): boolean {
  const [y, m, d] = date.split('-').map(Number);
  return WORK_DAYS.includes(new Date(y, m - 1, d).getDay()) && !isClosedDay(date, closedDays);
}

/** Праздники на ближайшие days дней — чтобы бот не предлагал их клиенту */
export function upcomingClosedDays(from: Date, days: number, closedDays: string[]): string[] {
  return buildDayLoads(from, days, new Map(), 0).map(d => d.date).filter(d => isClosedDay(d, closedDays));
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Дата дня по местному времени: toISOString дал бы UTC, и поздние записи уехали бы на соседний день */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function sumByDay(entries: { at: Date; amount: number }[]): Map<string, number> {
  const byDay = new Map<string, number>();
  for (const { at, amount } of entries) {
    const key = dayKey(at);
    byDay.set(key, round2((byDay.get(key) ?? 0) + amount));
  }
  return byDay;
}

export function buildDayLoads(from: Date, days: number, byDay: Map<string, number>, limit: number): DayLoad[] {
  const result: DayLoad[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const date = dayKey(d);
    const load = byDay.get(date) ?? 0;
    result.push({ date, load, limit, free: round2(Math.max(0, limit - load)) });
  }
  return result;
}

/** Бот может записать с превышением лимита дня на эту сумму: стоимость работ он знает с погрешностью */
export const BOT_DAY_TOLERANCE = 400;

/**
 * Поместится ли работа в день. Пустой день принимает и работу дороже лимита — иначе её
 * некуда было бы записать. Сумма неизвестна (0) — день подходит, пока он не заполнен.
 * tolerance — на сколько можно превысить лимит
 */
export function fitsDay(day: Pick<DayLoad, 'load' | 'limit'>, amount: number, tolerance = 0): boolean {
  if (day.load <= 0) return true;
  if (amount <= 0) return day.load < day.limit;
  return round2(day.load + amount) <= day.limit + tolerance;
}

/** Ближайшие рабочие дни, куда работа помещается, — что бот предложит вместо занятого */
export function suggestDays(days: DayLoad[], amount: number, count = 3, tolerance = 0, closedDays: string[] = []): DayLoad[] {
  return days.filter(d => isWorkingDay(d.date, closedDays) && fitsDay(d, amount, tolerance)).slice(0, count);
}

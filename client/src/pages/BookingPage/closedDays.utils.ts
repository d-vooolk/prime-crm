import dayjs, { Dayjs } from 'dayjs';

/** Нерабочий день: «ММ-ДД» — каждый год, «ГГГГ-ММ-ДД» — один раз (как на сервере, booking.logic.ts) */
export const closedDayValue = (date: Dayjs, yearly: boolean) => date.format(yearly ? 'MM-DD' : 'YYYY-MM-DD');

/** «25.12» — каждый год, «28.12.2026» — один раз */
export function closedDayLabel(value: string): string {
  const parts = value.split('-');
  return parts.length === 2 ? `${parts[1]}.${parts[0]}` : `${parts[2]}.${parts[1]}.${parts[0]}`;
}

/** Сначала ежегодные по порядку, потом разовые; прошедшие разовые не показываются и при сохранении убираются */
export function actualClosedDays(days: string[], now: Date = new Date()): string[] {
  const today = dayjs(now).format('YYYY-MM-DD');
  const yearly = days.filter(d => d.length === 5).sort();
  return [...yearly, ...days.filter(d => d.length === 10 && d >= today).sort()];
}

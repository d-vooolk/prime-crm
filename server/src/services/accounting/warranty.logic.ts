import { dealServicemen } from './salaryCalc';

/**
 * Гарантийные возвраты — закрытые записи с гарантийной услугой (Service.isWarranty).
 * Засчитываются тому, кто делал автомобиль, даже если саму гарантию сделал другой.
 */
export interface WarrantyVisit {
  closedAt: Date;
  servicemen: string[];
}

export type WarrantyPeriod = 'month' | 'prevMonth' | 'quarter' | 'year' | 'all';

export interface MonthCount { year: number; month: number; count: number }

/**
 * Чья гарантия: указанный в позиции (warrantyServiceman), иначе основной сотрудник записи;
 * нет и его — исполнители услуги. Каждый — один раз
 */
export function warrantyServicemen(
  items: (Parameters<typeof dealServicemen>[0][number] & { warrantyServiceman: string | null })[],
  mainServiceman: string | null,
): string[] {
  return [...new Set(items.flatMap((item) => {
    const owner = item.warrantyServiceman || mainServiceman;
    return owner ? [owner] : dealServicemen([item]);
  }))];
}

/** Календарные границы периода [from; to) */
export function warrantyRange(period: WarrantyPeriod, now: Date): { from: Date; to: Date } {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (period) {
    case 'month': return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1) };
    case 'prevMonth': return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1) };
    case 'quarter': return { from: new Date(y, Math.floor(m / 3) * 3, 1), to: new Date(y, Math.floor(m / 3) * 3 + 3, 1) };
    case 'year': return { from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1) };
    case 'all': return { from: new Date(0), to: new Date(y + 1, 0, 1) };
  }
}

/** Антирейтинг: у кого больше гарантий; поровну — выше тот, к кому вернулись позже. Без гарантий в список не попадают */
export function warrantyRating(visits: WarrantyVisit[], names: string[]): { name: string; count: number }[] {
  const allowed = new Set(names);
  const stats = new Map<string, { count: number; last: number }>();
  for (const v of visits) {
    for (const name of v.servicemen) {
      if (!allowed.has(name)) continue;
      const s = stats.get(name) ?? { count: 0, last: 0 };
      stats.set(name, { count: s.count + 1, last: Math.max(s.last, v.closedAt.getTime()) });
    }
  }
  return [...stats]
    .sort(([, a], [, b]) => b.count - a.count || b.last - a.last)
    .map(([name, { count }]) => ({ name, count }));
}

/** По календарным месяцам от первой гарантии до текущего месяца, пустые месяцы — с нулём */
export function warrantyMonths(visits: WarrantyVisit[], now: Date): MonthCount[] {
  if (!visits.length) return [];
  const index = (d: Date) => d.getFullYear() * 12 + d.getMonth();
  const counts = new Map<number, number>();
  for (const v of visits) counts.set(index(v.closedAt), (counts.get(index(v.closedAt)) ?? 0) + 1);
  const months: MonthCount[] = [];
  const last = Math.max(index(now), ...counts.keys());
  for (let i = Math.min(...counts.keys()); i <= last; i++) {
    months.push({ year: Math.floor(i / 12), month: (i % 12) + 1, count: counts.get(i) ?? 0 });
  }
  return months;
}

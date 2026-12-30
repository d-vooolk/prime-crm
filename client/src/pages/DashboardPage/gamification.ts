/** Показатели месяца для плиток дашборда: рекорд и изменение к прошлому месяцу — из помесячных рядов */

export interface MonthPoint {
  year: number;
  /** 1–12 */
  month: number;
  value: number;
}

// ─── Цель месяца ────────────────────────────────────

export interface MonthGoal {
  current: number;
  /** Лучший из прошлых месяцев (цель); 0 — истории нет */
  best: number;
  /** Прошлый месяц */
  previous: number;
  /** 0..1 — доля от рекорда (без истории — 1, если в месяце что-то есть) */
  progress: number;
  /** Текущий месяц уже побил прошлый рекорд */
  isRecord: boolean;
  /** Изменение к прошлому месяцу в процентах; null — сравнивать не с чем */
  deltaPct: number | null;
}

const isSameMonth = (p: MonthPoint, year: number, month: number) => p.year === year && p.month === month;

/** Текущий месяц против лучшего из предыдущих */
export function monthGoal(series: MonthPoint[], year: number, month: number): MonthGoal {
  const current = series.find(p => isSameMonth(p, year, month))?.value ?? 0;
  const past = series.filter(p => p.year < year || (p.year === year && p.month < month));
  const best = past.reduce((max, p) => Math.max(max, p.value), 0);
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const previous = series.find(p => isSameMonth(p, prevYear, prevMonth))?.value ?? 0;
  return {
    current,
    best,
    previous,
    progress: best > 0 ? Math.min(1, current / best) : (current > 0 ? 1 : 0),
    isRecord: best > 0 && current > best,
    deltaPct: previous > 0 ? ((current - previous) / previous) * 100 : null,
  };
}

// ─── Рекорд прошлого года ───────────────────────────

export interface YearGoal {
  year: number;
  month: number;
  current: number;
  /** С чем сравниваем: тот же месяц прошлого года, а без данных за него — прошлый месяц */
  kind: 'year' | 'month';
  target: MonthPoint;
}

/** Каждый месяц бьём результат прошлого года: декабрь против декабря. null — сравнивать не с чем */
export function yearGoal(series: MonthPoint[], year: number, month: number): YearGoal | null {
  const current = series.find(p => isSameMonth(p, year, month))?.value ?? 0;
  const filled = (y: number, m: number) => series.find(p => isSameMonth(p, y, m) && p.value > 0);
  const lastYear = filled(year - 1, month);
  if (lastYear) return { year, month, current, kind: 'year', target: lastYear };
  const previous = month === 1 ? filled(year - 1, 12) : filled(year, month - 1);
  return previous ? { year, month, current, kind: 'month', target: previous } : null;
}

/** Изменение последнего значения к предыдущему, % (null — не с чем сравнивать) */
export function lastDeltaPct(values: number[]): number | null {
  if (values.length < 2) return null;
  const prev = values[values.length - 2];
  const last = values[values.length - 1];
  return prev > 0 ? ((last - prev) / prev) * 100 : null;
}

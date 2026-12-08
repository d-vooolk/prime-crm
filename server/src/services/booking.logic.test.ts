import { describe, expect, it } from 'vitest';
import { buildDayLoads, dayKey, fitsDay, suggestDays, sumByDay } from './booking.logic';

describe('dayKey', () => {
  it('берёт местную дату, а не UTC', () => {
    expect(dayKey(new Date(2026, 11, 12, 23, 30))).toBe('2026-12-12');
    expect(dayKey(new Date(2026, 0, 5, 0, 10))).toBe('2026-01-05');
  });
});

describe('sumByDay', () => {
  it('складывает суммы одного дня и не путает соседние', () => {
    const byDay = sumByDay([
      { at: new Date(2026, 11, 12, 9), amount: 1000.1 },
      { at: new Date(2026, 11, 12, 18), amount: 500.2 },
      { at: new Date(2026, 11, 13, 9), amount: 700 },
    ]);
    expect(byDay.get('2026-12-12')).toBe(1500.3);
    expect(byDay.get('2026-12-13')).toBe(700);
  });
});

describe('buildDayLoads', () => {
  it('отдаёт подряд все дни периода, пустые — с нулём', () => {
    const days = buildDayLoads(new Date(2026, 11, 30), 3, new Map([['2026-12-31', 4000]]), 3500);
    expect(days.map(d => d.date)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(days[0]).toEqual({ date: '2026-12-30', load: 0, limit: 3500, free: 3500 });
    expect(days[1].free).toBe(0);
  });
});

describe('fitsDay', () => {
  const limit = 3500;
  it('бот может превысить лимит на допуск', () => {
    expect(fitsDay({ load: 3000, limit }, 900)).toBe(false);
    expect(fitsDay({ load: 3000, limit }, 900, 400)).toBe(true);
    expect(fitsDay({ load: 3000, limit }, 901, 400)).toBe(false);
  });
  it('помещается, пока сумма не выходит за лимит', () => {
    expect(fitsDay({ load: 2000, limit }, 1500)).toBe(true);
    expect(fitsDay({ load: 2000, limit }, 1500.01)).toBe(false);
  });

  it('пустой день принимает и работу дороже лимита', () => {
    expect(fitsDay({ load: 0, limit }, 5000)).toBe(true);
  });

  it('сумма неизвестна — подходит только незаполненный день', () => {
    expect(fitsDay({ load: 3400, limit }, 0)).toBe(true);
    expect(fitsDay({ load: 3500, limit }, 0)).toBe(false);
  });
});

describe('suggestDays', () => {
  it('предлагает ближайшие дни, где есть место', () => {
    const days = buildDayLoads(new Date(2026, 11, 12), 5, new Map([
      ['2026-12-12', 3500], ['2026-12-13', 1000], ['2026-12-14', 3000],
    ]), 3500);
    expect(suggestDays(days, 1200, 2).map(d => d.date)).toEqual(['2026-12-13', '2026-12-15']);
  });
});

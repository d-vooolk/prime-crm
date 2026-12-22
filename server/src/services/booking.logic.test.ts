import { describe, expect, it } from 'vitest';
import { buildDayLoads, dayKey, fitsDay, suggestDays, sumByDay, CLOSED_DAY_RE, isClosedDay, isWorkingDay, upcomingClosedDays } from './booking.logic';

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
    // 12 и 13 декабря 2026 — суббота и воскресенье: свободны, но мастерская не работает
    expect(suggestDays(days, 1200, 2).map(d => d.date)).toEqual(['2026-12-15', '2026-12-16']);
  });
});

describe('нерабочие дни', () => {
  const closed = ['12-25', '01-01', '2026-12-28'];

  it('ежегодные и разовые', () => {
    expect(isClosedDay('2026-12-25', closed)).toBe(true);
    expect(isClosedDay('2027-12-25', closed)).toBe(true);
    expect(isClosedDay('2026-12-28', closed)).toBe(true);
    expect(isClosedDay('2027-12-28', closed)).toBe(false);
    expect(isWorkingDay('2026-12-24', closed)).toBe(true);
    expect(isWorkingDay('2026-12-26', closed)).toBe(false);
  });

  it('пятница занята — предлагаются три рабочих дня, а не выходные и праздники', () => {
    const days = buildDayLoads(new Date(2026, 11, 25), 10, new Map(), 3500);
    expect(suggestDays(days, 1000, 3, 0, closed).map(d => d.date)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31']);
  });

  it('ближайшие праздники и формат записи', () => {
    expect(upcomingClosedDays(new Date(2026, 11, 22), 14, closed)).toEqual(['2026-12-25', '2026-12-28', '2027-01-01']);
    expect(['01-07', '2027-05-11'].every(d => CLOSED_DAY_RE.test(d))).toBe(true);
    expect(['1-7', '13-01', '2027-05-32'].some(d => CLOSED_DAY_RE.test(d))).toBe(false);
  });
});

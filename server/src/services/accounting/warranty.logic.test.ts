import { describe, expect, it } from 'vitest';
import { warrantyBreakdown, warrantyMonths, warrantyRange, warrantyRating, warrantyServicemen } from './warranty.logic';

const service = { customPercent: null };
const item = (servicemanName: string | null, warrantyServiceman: string | null = null, servicemanSplit: unknown = null) =>
  ({ servicemanName, warrantyServiceman, servicemanSplit, netProfit: 0, service });
const visit = (date: string, ...servicemen: string[]) => ({ date: new Date(date), closed: true, servicemen });

describe('warrantyServicemen', () => {
  it('гарантию сделал другой — засчитывается указанному в «Чья гарантия»', () => {
    expect(warrantyServicemen([item('Пётр', 'Иван')], 'Пётр')).toEqual(['Иван']);
  });

  it('не указано — основному сотруднику записи, нет и его — исполнителю', () => {
    expect(warrantyServicemen([item('Пётр')], 'Иван')).toEqual(['Иван']);
    expect(warrantyServicemen([item('Пётр')], null)).toEqual(['Пётр']);
    expect(warrantyServicemen([item(null)], null)).toEqual([]);
  });

  it('основного нет, работа разделена — всем участникам, каждому один раз', () => {
    const split = [{ name: 'Иван', amount: 0 }, { name: 'Пётр', amount: 0 }];
    expect(warrantyServicemen([item(null, null, split), item('Иван')], null)).toEqual(['Иван', 'Пётр']);
  });
});

describe('warrantyRating', () => {
  const visits = [
    visit('2026-12-01T10:00', 'Иван'), visit('2026-12-02T10:00', 'Пётр'),
    visit('2026-12-03T10:00', 'Пётр', 'Олег'), visit('2026-12-04T10:00', 'Уволенный'),
  ];

  it('больше гарантий — выше, поровну — выше тот, к кому вернулись позже; посторонних нет', () => {
    expect(warrantyRating(visits, ['Иван', 'Пётр', 'Олег', 'Без гарантий'])).toEqual([
      { name: 'Пётр', count: 2 }, { name: 'Олег', count: 1 }, { name: 'Иван', count: 1 },
    ]);
  });
});

describe('warrantyBreakdown', () => {
  it('закрытые и в работе; конец периода не входит', () => {
    const visits = [
      visit('2026-12-01T00:00', 'Иван'),
      { ...visit('2026-12-24T10:00'), closed: false },
      visit('2026-12-31T23:00', 'Пётр'),
      visit('2027-01-01T00:00', 'Иван'), visit('2026-11-30T23:59', 'Иван'),
    ];
    expect(warrantyBreakdown(visits, new Date(2026, 11, 1), new Date(2027, 0, 1)))
      .toEqual({ count: 3, closed: 2, active: 1 });
  });
});

describe('warrantyMonths', () => {
  it('заполняет пустые месяцы через границу года', () => {
    expect(warrantyMonths([visit('2025-11-13T10:00', 'Иван'), visit('2025-11-20T10:00', 'Иван')], new Date('2026-01-05T10:00'))).toEqual([
      { year: 2025, month: 11, count: 2 }, { year: 2025, month: 12, count: 0 }, { year: 2026, month: 1, count: 0 },
    ]);
  });

  it('гарантий не было — пусто', () => {
    expect(warrantyMonths([], new Date())).toEqual([]);
  });
});

describe('warrantyRange', () => {
  it('неделя в воскресенье — с понедельника по это воскресенье', () => {
    const { from, to } = warrantyRange('week', new Date(2026, 11, 27, 15));
    expect([from, to]).toEqual([new Date(2026, 11, 21), new Date(2026, 11, 28)]);
  });

  it('прошлый месяц в январе — декабрь прошлого года', () => {
    const { from, to } = warrantyRange('prevMonth', new Date(2026, 0, 10));
    expect([from, to]).toEqual([new Date(2025, 11, 1), new Date(2026, 0, 1)]);
  });

  it('четвёртый квартал заканчивается с годом', () => {
    const { from, to } = warrantyRange('quarter', new Date(2026, 11, 24));
    expect([from, to]).toEqual([new Date(2026, 9, 1), new Date(2027, 0, 1)]);
  });
});

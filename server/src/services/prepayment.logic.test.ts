import { describe, expect, it } from 'vitest';
import { alignItemsPrepaid, planPrepayment, prepaidNet, PrepaymentRow } from './prepayment.logic';

const OLD = new Date(2026, 10, 28, 12);
const NOW = new Date(2026, 11, 5, 12);
const row = (p: Partial<PrepaymentRow> = {}): PrepaymentRow => ({
  id: 'r1', type: 'INCOME', amount: 100, date: OLD, currency: null, currencyAmount: null, currencyRate: null, linkedIncomeId: null, ...p,
});
const usd = row({ id: 'usd', amount: 300, currency: 'USD', currencyAmount: 100, currencyRate: 3 });
const usdTransfer = row({ id: 'cap', type: 'EXPENSE', amount: 300, linkedIncomeId: 'usd' });
const EMPTY = { deleteIds: [], reduce: [], createRuble: [], createCurrency: [] };

describe('planPrepayment', () => {
  it('ничего не изменилось — приходы и их даты не трогаются', () => {
    const rows = [row(), row({ id: 'r2', type: 'INCOME_RS', amount: 50 }), usd, usdTransfer];
    expect(planPrepayment(rows, { cash: 100, card: 50, currency: [{ currency: 'USD', amount: 100, rate: 3 }] }, NOW)).toEqual(EMPTY);
  });

  it('первая предоплата и доплата — приход сегодня на разницу', () => {
    expect(planPrepayment([], { cash: 100, card: 0, currency: [] }, NOW).createRuble).toEqual([{ type: 'INCOME', amount: 100, date: NOW }]);
    expect(planPrepayment([row()], { cash: 150, card: 0, currency: [] }, NOW)).toEqual({
      ...EMPTY, createRuble: [{ type: 'INCOME', amount: 50, date: NOW }],
    });
  });

  it('уменьшили — последний приход меньше, дата прежняя', () => {
    const rows = [row(), row({ id: 'r2', amount: 40, date: NOW })];
    expect(planPrepayment(rows, { cash: 70, card: 0, currency: [] }, NOW)).toEqual({
      ...EMPTY, deleteIds: ['r2'], reduce: [{ id: 'r1', amount: 70 }],
    });
  });

  it('исправили способ оплаты — новый приход с датой прежнего', () => {
    expect(planPrepayment([row()], { cash: 0, card: 100, currency: [] }, NOW)).toEqual({
      ...EMPTY, deleteIds: ['r1'], createRuble: [{ type: 'INCOME_RS', amount: 100, date: OLD }],
    });
  });

  it('исправили курс валюты — заменяется только она, с прежней датой', () => {
    const part = { currency: 'USD', amount: 100, rate: 3.1 };
    expect(planPrepayment([row(), usd, usdTransfer], { cash: 100, card: 0, currency: [part] }, NOW)).toEqual({
      ...EMPTY, deleteIds: ['usd'], createCurrency: [{ part, date: OLD }],
    });
  });

  it('после возврата приход и возврат остаются на месте', () => {
    const rows = [row(), row({ id: 'refund', type: 'EXPENSE', amount: 100 })];
    expect(planPrepayment(rows, { cash: 0, card: 0, currency: [] }, NOW)).toEqual(EMPTY);
    expect(planPrepayment(rows, { cash: 60, card: 0, currency: [] }, NOW).createRuble).toEqual([{ type: 'INCOME', amount: 60, date: NOW }]);
  });
});

describe('prepaidNet', () => {
  it('возврат вычитается, отчисление валюты в капитал — нет', () => {
    const rows = [row(), row({ id: 'x', type: 'EXPENSE', amount: 30 }), usd, usdTransfer];
    expect(prepaidNet(rows)).toEqual({ cash: 70, card: 0, total: 370 });
  });
});

describe('alignItemsPrepaid', () => {
  const item = (id: string, prepaidAmount: number, prepaidByCard = false, prepaidCurrency: string | null = null) =>
    ({ id, prepaidAmount, prepaidByCard, prepaidCurrency });
  it('остаток раскладывается по позициям, валюта не меняется', () => {
    expect(alignItemsPrepaid([item('a', 50), item('b', 50), item('c', 20, true), item('d', 300, false, 'USD')], { cash: 70, card: 0 }))
      .toEqual([{ id: 'b', prepaidAmount: 20 }, { id: 'c', prepaidAmount: 0 }]);
  });
  it('возврата не было — без изменений', () => {
    expect(alignItemsPrepaid([item('a', 50)], { cash: 50, card: 0 })).toEqual([]);
  });
});

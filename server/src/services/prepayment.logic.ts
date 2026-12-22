/**
 * Предоплата записи в кассе. Приходы не пересоздаются при каждой правке: дата прихода — день, когда
 * деньги действительно взяли, поэтому меняется только разница. Возврат при отмене — отдельный
 * расход (isPrepayment, без linkedIncomeId), он вычитается из внесённого.
 */

export interface PrepaymentRow {
  id: string;
  /** INCOME — наличные и валюта, INCOME_RS — безнал, EXPENSE — возврат или отчисление валюты в капитал */
  type: string;
  amount: number;
  date: Date;
  currency: string | null;
  currencyAmount: number | null;
  currencyRate: number | null;
  /** Заполнено у «Отчисления в капитал» — это не возврат клиенту */
  linkedIncomeId: string | null;
}

export interface PrepaymentPart<C extends string = string> {
  currency: C;
  amount: number;
  rate: number;
}

export interface PrepaymentPlan<C extends string = string> {
  deleteIds: string[];
  reduce: { id: string; amount: number }[];
  createRuble: { type: 'INCOME' | 'INCOME_RS'; amount: number; date: Date }[];
  createCurrency: { part: PrepaymentPart<C>; date: Date }[];
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const sum = (rows: { amount: number }[]) => round2(rows.reduce((s, r) => s + r.amount, 0));

const cashRows = (rows: PrepaymentRow[]) => rows.filter(r => r.type === 'INCOME' && !r.currency);
const cardRows = (rows: PrepaymentRow[]) => rows.filter(r => r.type === 'INCOME_RS');
const currencyRows = (rows: PrepaymentRow[]) => rows.filter(r => r.type === 'INCOME' && r.currency);
const refundRows = (rows: PrepaymentRow[]) => rows.filter(r => r.type === 'EXPENSE' && !r.linkedIncomeId);

/** Внесено за вычетом возвратов. Валюта (byn — эквивалент) не возвращается через кассу: она в капитале */
export function prepaidNet(rows: PrepaymentRow[]) {
  const cash = round2(sum(cashRows(rows)) - sum(refundRows(rows)));
  const card = sum(cardRows(rows));
  return { cash, card, total: round2(cash + card + sum(currencyRows(rows))) };
}

/** Уменьшить приходы на сумму by, начиная с последних; дата остального не меняется */
export function reduceRows(rows: PrepaymentRow[], by: number) {
  const deleteIds: string[] = [];
  const reduce: { id: string; amount: number }[] = [];
  const dates: Date[] = [];
  let left = round2(by);
  for (const row of [...rows].sort((a, b) => b.date.getTime() - a.date.getTime())) {
    if (left <= 0) break;
    dates.push(row.date);
    if (row.amount <= left) deleteIds.push(row.id);
    else reduce.push({ id: row.id, amount: round2(row.amount - left) });
    left = round2(left - Math.min(row.amount, left));
  }
  return { deleteIds, reduce, dates };
}

export const reduceCard = (rows: PrepaymentRow[], by: number) => reduceRows(cardRows(rows), by);

/**
 * Что изменить в кассе, чтобы предоплата стала desired. Совпадающее не трогается, доплата — приход
 * сегодня. Если вместе с добавлением что-то убрали (наличные → РС, другой курс), это исправление,
 * и новый приход получает дату убранного.
 */
export function planPrepayment<C extends string>(
  rows: PrepaymentRow[],
  desired: { cash: number; card: number; currency: PrepaymentPart<C>[] },
  now: Date,
): PrepaymentPlan<C> {
  const net = prepaidNet(rows);
  const cashDiff = round2(desired.cash - net.cash);
  const cardDiff = round2(desired.card - net.card);

  const cash = reduceRows(cashRows(rows), Math.max(0, -cashDiff));
  const card = reduceRows(cardRows(rows), Math.max(0, -cardDiff));

  const unmatched = [...currencyRows(rows)];
  const newParts = desired.currency.filter(part => {
    const idx = unmatched.findIndex(r => r.currency === part.currency
      && round2(r.currencyAmount ?? 0) === round2(part.amount)
      && Math.abs((r.currencyRate ?? 0) - part.rate) < 0.00005);
    if (idx === -1) return true;
    unmatched.splice(idx, 1);
    return false;
  });

  const removedDates = [...unmatched.map(r => r.date), ...cash.dates, ...card.dates];
  const date = removedDates[0] ?? now;

  return {
    deleteIds: [...unmatched.map(r => r.id), ...cash.deleteIds, ...card.deleteIds],
    reduce: [...cash.reduce, ...card.reduce],
    createRuble: [
      ...(cashDiff > 0 ? [{ type: 'INCOME' as const, amount: cashDiff, date }] : []),
      ...(cardDiff > 0 ? [{ type: 'INCOME_RS' as const, amount: cardDiff, date }] : []),
    ],
    createCurrency: newParts.map(part => ({ part, date })),
  };
}

/**
 * Предоплата позиций после частичного возврата: внесённое раскладывается по позициям по порядку.
 * Возвращаются только позиции, у которых сумма изменилась. Валюта не меняется
 */
export function alignItemsPrepaid(
  items: { id: string; prepaidAmount: number; prepaidByCard: boolean; prepaidCurrency: string | null }[],
  net: { cash: number; card: number },
): { id: string; prepaidAmount: number }[] {
  const left = { cash: Math.max(0, net.cash), card: Math.max(0, net.card) };
  const changed: { id: string; prepaidAmount: number }[] = [];
  for (const item of items) {
    if (item.prepaidCurrency || item.prepaidAmount <= 0) continue;
    const key = item.prepaidByCard ? 'card' : 'cash';
    const amount = round2(Math.min(item.prepaidAmount, left[key]));
    left[key] = round2(left[key] - amount);
    if (amount !== item.prepaidAmount) changed.push({ id: item.id, prepaidAmount: amount });
  }
  return changed;
}

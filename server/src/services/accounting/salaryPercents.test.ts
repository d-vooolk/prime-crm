import { describe, expect, it } from 'vitest';
import { dealPayments, fitSplit, freezePercents, itemPercent } from './salaryCalc';

const service = { customPercent: null, category: { customPercent: null } };
const item = (over = {}) => ({ servicemanName: 'Иван', servicemanSplit: null, netProfit: 100, service, ...over });

describe('проценты закрытой сделки', () => {
  it('запомненный процент важнее нового', () => {
    const closed = item({ salaryPercents: [{ name: 'Иван', percent: 30 }] });
    expect(itemPercent(closed, 'Иван', 50)).toBe(30);
    expect(dealPayments([closed], new Map([['Иван', 50]])).get('Иван')).toBe(30);
  });

  it('открытая сделка — по текущему, процент услуги важнее личного', () => {
    expect(itemPercent(item(), 'Иван', 40)).toBe(40);
    expect(itemPercent(item({ service: { customPercent: 0 } }), 'Иван', 40)).toBe(0);
  });

  it('при правке прежний сотрудник остаётся со своим процентом, новый — с текущим', () => {
    const split = item({ servicemanName: null, servicemanSplit: [{ name: 'Иван', amount: 50 }, { name: 'Пётр', amount: 50 }] });
    expect(freezePercents(split, new Map([['Иван', 50], ['Пётр', 25]]), [{ name: 'Иван', percent: 30 }]))
      .toEqual([{ name: 'Иван', percent: 30 }, { name: 'Пётр', percent: 25 }]);
  });
});

describe('fitSplit', () => {
  const split = [{ name: 'Иван', amount: 60 }, { name: 'Пётр', amount: 40 }];

  it('прибыль изменилась, доли не трогали — пропорционально в обе стороны', () => {
    const prev = { servicemanSplit: split, netProfit: 100 };
    expect(fitSplit(split, 50, prev)?.map(e => e.amount)).toEqual([30, 20]);
    expect(fitSplit(split, 200, prev)?.map(e => e.amount)).toEqual([120, 80]);
  });

  it('доли задали заново или прибыль та же — не меняются', () => {
    expect(fitSplit(split, 150, { servicemanSplit: [{ name: 'Иван', amount: 100 }], netProfit: 100 })).toBeNull();
    expect(fitSplit(split, 100, { servicemanSplit: split, netProfit: 100 })).toBeNull();
  });

  it('больше прибыли быть не могут, копейки сходятся', () => {
    const three = ['а', 'б', 'в'].map(name => ({ name, amount: 50 }));
    const result = fitSplit(three, 100)!;
    expect(Math.round(result.reduce((s, e) => s + e.amount, 0) * 100)).toBe(10000);
    expect(fitSplit(split, -10)?.map(e => e.amount)).toEqual([0, 0]);
  });
});

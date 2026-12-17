import { describe, expect, it } from 'vitest';
import { nameWithSide, sideForServiceman } from '../utils/itemSide';
import { servicemanShare } from '../services/accounting/salaryCalc';

describe('стороны услуги', () => {
  it('название со стороной', () => {
    expect(nameWithSide('Замена стекла', 'RIGHT')).toBe('Замена стекла — правая сторона');
    expect(nameWithSide('Замена стекла', null)).toBe('Замена стекла');
  });

  it('пара по сторонам: у сотрудника — его сторона', () => {
    const item = {
      side: 'PAIR' as const,
      servicemanSplit: [{ name: 'Иван', amount: 50, side: 'LEFT' }, { name: 'Пётр', amount: 50, side: 'RIGHT' }],
    };
    expect(sideForServiceman(item, 'Пётр')).toBe('RIGHT');
    expect(sideForServiceman({ side: 'PAIR', servicemanSplit: null }, 'Иван')).toBe('PAIR');
  });

  it('сотрудник на обеих сторонах — доли складываются', () => {
    const split = [{ name: 'Иван', amount: 40, side: 'LEFT' }, { name: 'Иван', amount: 60, side: 'RIGHT' }];
    expect(servicemanShare({ servicemanName: null, servicemanSplit: split, netProfit: 100 }, 'Иван')).toBe(100);
    expect(sideForServiceman({ side: 'PAIR', servicemanSplit: split }, 'Иван')).toBe('PAIR');
  });
});

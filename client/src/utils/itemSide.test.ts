import { describe, expect, it } from 'vitest';
import { initialSide, isSplitBySides, nameWithSide, quantityForSide, sideForQuantity, splitBySides, splitEntryName, withoutSides } from './itemSide';

describe('itemSide', () => {
  it('название со стороной', () => {
    expect(nameWithSide('Замена стекла', 'LEFT')).toBe('Замена стекла — левая сторона');
    expect(nameWithSide('Замена стекла', 'PAIR')).toBe('Замена стекла — обе стороны');
    expect(nameWithSide('Полировка', null)).toBe('Полировка');
  });

  it('пара ставит количество 2, сторона — 1', () => {
    expect(quantityForSide('PAIR', 1)).toBe(2);
    expect(quantityForSide('LEFT', 2)).toBe(1);
    expect(quantityForSide('RIGHT', 1)).toBe(1);
  });

  it('количество 2 — пара, с пары на 1 — лево, сторона сохраняется', () => {
    expect(sideForQuantity(2, 'RIGHT')).toBe('PAIR');
    expect(sideForQuantity(1, 'PAIR')).toBe('LEFT');
    expect(sideForQuantity(1, 'RIGHT')).toBe('RIGHT');
    expect(sideForQuantity(1, undefined)).toBe('LEFT');
  });
});

describe('разделение пары по сторонам', () => {
  it('поровну, имена — первых двух', () => {
    const split = splitBySides([{ name: 'Иван', amount: 100 }, { name: 'Пётр', amount: 0 }, { name: 'Олег', amount: 5 }], 100.01);
    expect(split).toEqual([
      { name: 'Иван', amount: 50.01, side: 'LEFT' },
      { name: 'Пётр', amount: 50, side: 'RIGHT' },
    ]);
    expect(isSplitBySides(split)).toBe(true);
    expect(splitEntryName(split[1])).toBe('Пётр (П)');
    expect(withoutSides(split)).toEqual([{ name: 'Иван', amount: 50.01 }, { name: 'Пётр', amount: 50 }]);
    expect(isSplitBySides(withoutSides(split))).toBe(false);
  });
});

describe('сторона по умолчанию', () => {
  it('из настроек услуги; «Пара» по умолчанию — цена за пару, количество 1', () => {
    expect(initialSide('RIGHT')).toEqual({ side: 'RIGHT', quantity: 1 });
    expect(initialSide('PAIR')).toEqual({ side: 'PAIR', quantity: 1 });
    expect(initialSide(undefined)).toEqual({ side: 'LEFT', quantity: 1 });
  });
  it('количество от бота главнее', () => {
    expect(initialSide('RIGHT', 2)).toEqual({ side: 'PAIR', quantity: 2 });
    expect(initialSide('PAIR', 1)).toEqual({ side: 'PAIR', quantity: 1 });
  });
});

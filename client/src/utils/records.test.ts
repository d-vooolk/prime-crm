import { describe, expect, it } from 'vitest';
import type { Record } from '@/types';
import { openSum, recordStage, recordUnpaid, sortDayRecords, sortIncomplete } from './records';

const rec = (items: Array<{ price: number; quantity: number; prepaidAmount?: number }>, finalPrice?: number) =>
  ({ items, deal: finalPrice === undefined ? null : { finalPrice } } as unknown as Record);

describe('recordUnpaid', () => {
  it('сумма позиций с учётом количества', () => {
    expect(recordUnpaid(rec([{ price: 100, quantity: 2 }, { price: 50, quantity: 1 }]))).toBe(250);
  });

  it('вычитает предоплату', () => {
    expect(recordUnpaid(rec([{ price: 100, quantity: 1, prepaidAmount: 30 }]))).toBe(70);
  });

  it('не уходит в минус при переплате', () => {
    expect(recordUnpaid(rec([{ price: 100, quantity: 1, prepaidAmount: 150 }]))).toBe(0);
  });

  it('у закрытой — итог сделки, предоплату повторно не вычитаем', () => {
    expect(recordUnpaid(rec([{ price: 100, quantity: 1, prepaidAmount: 30 }], 120))).toBe(120);
  });
});

describe('sortDayRecords', () => {
  const rec = (id: string, status: 'ACTIVE' | 'CLOSED' | 'CANCELLED', time: string, readyAt: string | null = null) =>
    ({ id, status, readyAt, scheduledAt: `2026-12-22T${time}:00.000Z` });

  it('активные по времени, затем закрытые, отменённые — последними', () => {
    const list = [
      rec('отменена', 'CANCELLED', '08:00'), rec('закрыта 2', 'CLOSED', '12:00'), rec('активна 2', 'ACTIVE', '15:00'),
      rec('закрыта 1', 'CLOSED', '09:00'), rec('активна 1', 'ACTIVE', '10:00'),
    ];
    expect(sortDayRecords(list).map(r => r.id)).toEqual(['активна 1', 'активна 2', 'закрыта 1', 'закрыта 2', 'отменена']);
  });
});

describe('готовые к выдаче', () => {
  const rec = (id: string, status: 'ACTIVE' | 'CLOSED', readyAt: string | null = null) =>
    ({ id, status, readyAt, scheduledAt: '2026-12-22T10:00:00.000Z' });
  const ready = '2026-12-22T12:00:00.000Z';

  it('в столбце дня — после активных и до закрытых', () => {
    const list = [rec('закрыта', 'CLOSED', ready), rec('готова', 'ACTIVE', ready), rec('активна', 'ACTIVE')];
    expect(sortDayRecords(list).map(r => r.id)).toEqual(['активна', 'готова', 'закрыта']);
  });

  it('в незавершённых — под активными, остальной порядок не меняется', () => {
    const list = [rec('готова 1', 'ACTIVE', ready), rec('а', 'ACTIVE'), rec('готова 2', 'ACTIVE', ready), rec('б', 'ACTIVE')];
    expect(sortIncomplete(list).map(r => r.id)).toEqual(['а', 'б', 'готова 1', 'готова 2']);
  });
});

describe('со скрытой суммой — самые последние', () => {
  const rec = (id: string, status: 'ACTIVE' | 'CLOSED' | 'CANCELLED', sumHidden = false, readyAt: string | null = null) =>
    ({ id, status, sumHidden, readyAt, scheduledAt: '2026-12-22T10:00:00.000Z' });
  const ready = '2026-12-22T12:00:00.000Z';

  it('в столбце дня — ниже отменённых; у закрытой отметка уже не действует', () => {
    const list = [
      rec('скрыта, готова', 'ACTIVE', true, ready), rec('скрыта', 'ACTIVE', true), rec('отменена', 'CANCELLED'),
      rec('закрыта', 'CLOSED', true), rec('активна', 'ACTIVE'),
    ];
    expect(sortDayRecords(list).map(r => r.id)).toEqual(['активна', 'закрыта', 'отменена', 'скрыта', 'скрыта, готова']);
  });

  it('в незавершённых — под готовыми к выдаче', () => {
    const list = [rec('скрыта', 'ACTIVE', true), rec('готова', 'ACTIVE', false, ready), rec('активна', 'ACTIVE')];
    expect(sortIncomplete(list).map(r => r.id)).toEqual(['активна', 'готова', 'скрыта']);
  });
});

describe('openSum', () => {
  const rec = (status: 'ACTIVE' | 'CLOSED' | 'CANCELLED', price: number, sumHidden = false) =>
    ({ status, sumHidden, items: [{ price, quantity: 1 }] } as unknown as Record);

  it('только активные и без «Скрыть сумму»', () => {
    expect(openSum([rec('ACTIVE', 100), rec('ACTIVE', 5000, true), rec('CLOSED', 200), rec('CANCELLED', 300)])).toBe(100);
  });
});

describe('recordStage', () => {
  const readyAt = '2026-12-24T10:00:00.000Z';

  it('активная с отметкой — «Готов к выдаче», без неё — просто активная', () => {
    expect(recordStage({ status: 'ACTIVE', readyAt })).toBe('READY');
    expect(recordStage({ status: 'ACTIVE', readyAt: null })).toBe('ACTIVE');
  });

  it('после закрытия отметка не показывается', () => {
    expect(recordStage({ status: 'CLOSED', readyAt })).toBe('CLOSED');
  });
});

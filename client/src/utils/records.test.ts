import { describe, expect, it } from 'vitest';
import type { Record } from '@/types';
import { recordUnpaid, sortDayRecords } from './records';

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
  const rec = (id: string, status: 'ACTIVE' | 'CLOSED' | 'CANCELLED', time: string) =>
    ({ id, status, scheduledAt: `2026-12-22T${time}:00.000Z` });

  it('активные по времени, затем закрытые, отменённые — последними', () => {
    const list = [
      rec('отменена', 'CANCELLED', '08:00'), rec('закрыта 2', 'CLOSED', '12:00'), rec('активна 2', 'ACTIVE', '15:00'),
      rec('закрыта 1', 'CLOSED', '09:00'), rec('активна 1', 'ACTIVE', '10:00'),
    ];
    expect(sortDayRecords(list).map(r => r.id)).toEqual(['активна 1', 'активна 2', 'закрыта 1', 'закрыта 2', 'отменена']);
  });
});

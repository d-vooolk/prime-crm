import { describe, expect, it } from 'vitest';
import { adjustmentPushPayload } from './adjustmentPush';

describe('adjustmentPushPayload', () => {
  it('премия — сумма в заголовке, причина и месяц ЗП в тексте', () => {
    expect(adjustmentPushPayload({ id: 'a1', type: 'BONUS', amount: 1500, reason: 'Wiki: BMW X5', year: 2026, month: 12 })).toEqual({
      title: 'Премия 1 500 р.',
      body: 'Wiki: BMW X5\nЗП за Дек 2026',
      url: '/accounting?tab=salary',
      tag: 'salary-adjustment-a1',
    });
  });

  it('штраф', () => {
    expect(adjustmentPushPayload({ id: 'a2', type: 'FINE', amount: 50.5, reason: 'Опоздание', year: 2026, month: 1 }).title)
      .toBe('Штраф 50,5 р.');
  });
});

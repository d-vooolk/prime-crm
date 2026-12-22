import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import { actualClosedDays, closedDayLabel, closedDayValue } from './closedDays.utils';

describe('нерабочие дни', () => {
  it('значение и подпись', () => {
    const d = dayjs('2026-12-25');
    expect(closedDayValue(d, true)).toBe('12-25');
    expect(closedDayValue(d, false)).toBe('2026-12-25');
    expect(closedDayLabel('12-25')).toBe('25.12');
    expect(closedDayLabel('2026-12-28')).toBe('28.12.2026');
  });

  it('прошедшие разовые убираются, ежегодные — первыми', () => {
    expect(actualClosedDays(['2026-12-28', '2026-12-01', '12-25', '01-01'], new Date(2026, 11, 22)))
      .toEqual(['01-01', '12-25', '2026-12-28']);
  });
});

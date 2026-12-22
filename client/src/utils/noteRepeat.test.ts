import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import { noteMatchesDay } from './noteRepeat';

describe('noteMatchesDay', () => {
  it('31-е в феврале — последний день, повторы не раньше даты заметки', () => {
    const d = dayjs('2026-01-31');
    expect(noteMatchesDay(d, 'MONTHLY', dayjs('2026-02-28T10:00'))).toBe(true);
    expect(noteMatchesDay(d, 'MONTHLY', dayjs('2026-03-30'))).toBe(false);
    expect(noteMatchesDay(d, 'DAILY', dayjs('2026-01-30'))).toBe(false);
    expect(noteMatchesDay(d, 'WEEKLY', dayjs('2026-02-07'))).toBe(true);
    expect(noteMatchesDay(d, null, dayjs('2026-01-31T09:00'))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { isReminderDue, ReminderCandidate } from './smsReminder.logic';

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const rec = (p: Partial<ReminderCandidate> = {}): ReminderCandidate => ({
  scheduledAt: at(10, 12), createdAt: at(1, 12), scheduledChangedAt: null, smsLogs: [], ...p,
});

describe('isReminderDue', () => {
  it('за сутки и позже, если не ушло вовремя, но не раньше и не слишком поздно', () => {
    expect(isReminderDue(rec(), at(9, 11))).toBe(false);
    expect(isReminderDue(rec(), at(9, 12))).toBe(true);
    expect(isReminderDue(rec(), at(9, 14))).toBe(true);
    expect(isReminderDue(rec(), at(9, 16))).toBe(false);
  });
  it('уже отправлено — второй раз нет', () => {
    expect(isReminderDue(rec({ smsLogs: [{ status: 'sent', sentAt: at(9, 12) }] }), at(9, 13))).toBe(false);
  });
  it('не ушло — повтор через 30 минут, всего три попытки', () => {
    const failed = (h: number, m = 0) => ({ status: 'failed', sentAt: at(9, h, m) });
    expect(isReminderDue(rec({ smsLogs: [failed(12)] }), at(9, 12, 10))).toBe(false);
    expect(isReminderDue(rec({ smsLogs: [failed(12)] }), at(9, 12, 30))).toBe(true);
    expect(isReminderDue(rec({ smsLogs: [failed(12), failed(12, 30), failed(13)] }), at(9, 14))).toBe(false);
  });
  it('перенесли после напоминания — на новую дату приходит своё', () => {
    const r = rec({ scheduledChangedAt: at(7, 10), smsLogs: [{ status: 'sent', sentAt: at(6, 12) }] });
    expect(isReminderDue(r, at(9, 12))).toBe(true);
  });
  it('записали или перенесли меньше чем за сутки — не нужно', () => {
    expect(isReminderDue(rec({ createdAt: at(9, 12, 30) }), at(9, 12, 35))).toBe(false);
    expect(isReminderDue(rec({ scheduledChangedAt: at(9, 13) }), at(9, 13, 5))).toBe(false);
  });
});

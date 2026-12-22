const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** Напоминание уходит за сутки; +10 минут — шаг проверки 5 минут */
export const REMINDER_FROM_MS = 24 * HOUR + 10 * MINUTE;
/** Не ушло вовремя (сбой, перезапуск) — догоняем до 21 часа до визита, позже уже поздно вечером */
export const REMINDER_UNTIL_MS = 21 * HOUR;
const RETRY_AFTER_MS = 30 * MINUTE;
const MAX_ATTEMPTS = 3;

export interface ReminderCandidate {
  scheduledAt: Date;
  createdAt: Date;
  /** Когда запись последний раз перенесли на другое время */
  scheduledChangedAt: Date | null;
  smsLogs: { status: string; sentAt: Date }[];
}

/**
 * Пора ли отправить напоминание. Попытки до переноса не в счёт: на новую дату напоминание своё.
 * Записали или перенесли меньше чем за сутки — не нужно, клиент только что получил SMS.
 */
export function isReminderDue(r: ReminderCandidate, now: Date): boolean {
  const before = r.scheduledAt.getTime() - now.getTime();
  if (before > REMINDER_FROM_MS || before < REMINDER_UNTIL_MS) return false;
  const since = r.scheduledChangedAt ?? r.createdAt;
  if (r.scheduledAt.getTime() - since.getTime() < 24 * HOUR) return false;
  const attempts = r.smsLogs.filter(l => l.sentAt >= since);
  if (attempts.some(l => l.status === 'sent') || attempts.length >= MAX_ATTEMPTS) return false;
  return attempts.every(l => now.getTime() - l.sentAt.getTime() >= RETRY_AFTER_MS);
}

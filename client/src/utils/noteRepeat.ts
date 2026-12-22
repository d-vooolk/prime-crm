import type { Dayjs } from 'dayjs';

/**
 * Приходится ли напоминание заметки на этот день — те же правила, что на сервере (noteReminders.ts):
 * повторы не раньше даты заметки, 29–31 число в коротком месяце — последний день
 */
export function noteMatchesDay(noteDate: Dayjs, repeat: string | null, now: Dayjs): boolean {
  if (now.isBefore(noteDate, 'day')) return false;
  if (!repeat) return noteDate.isSame(now, 'day');
  if (repeat === 'DAILY') return true;
  if (repeat === 'WEEKLY') return now.day() === noteDate.day();
  if (repeat === 'MONTHLY') return now.date() === Math.min(noteDate.date(), now.daysInMonth());
  return false;
}

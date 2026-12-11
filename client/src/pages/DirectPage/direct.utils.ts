import dayjs from 'dayjs';
import 'dayjs/locale/ru';
import type { IgDialog, IgMessage, IgReplyWindow } from '@/api/instagram.api';

/** Подпись собеседника: имя из профиля, иначе @username */
export function dialogTitle(d: { name: string | null; username: string | null }): string {
  return d.name?.trim() || (d.username ? `@${d.username}` : 'Собеседник Instagram');
}

/** Строка под именем в списке: последнее сообщение, наше — с «Вы:» */
export function dialogPreview(d: Pick<IgDialog, 'lastText' | 'lastFromUs' | 'lastHasAttachments'>): string {
  const text = d.lastText?.trim() || (d.lastHasAttachments ? 'Вложение' : '');
  return d.lastFromUs ? `Вы: ${text}` : text;
}

/** Время в списке: сегодня — часы, вчера — «вчера», в этом году — «9 дек», раньше — дата */
export function dialogTime(iso: string, now: Date = new Date()): string {
  const t = dayjs(iso).locale('ru');
  const today = dayjs(now);
  if (t.isSame(today, 'day')) return t.format('HH:mm');
  if (t.isSame(today.subtract(1, 'day'), 'day')) return 'вчера';
  if (t.isSame(today, 'year')) return t.format('D MMM').replace('.', '');
  return t.format('DD.MM.YYYY');
}

/** Разделитель дней в переписке */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const t = dayjs(iso).locale('ru');
  const today = dayjs(now);
  if (t.isSame(today, 'day')) return 'Сегодня';
  if (t.isSame(today.subtract(1, 'day'), 'day')) return 'Вчера';
  return t.format(t.isSame(today, 'year') ? 'D MMMM' : 'D MMMM YYYY');
}

export type DirectRow =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'message'; key: string; message: IgMessage };

/** Сообщения с разделителями дней */
export function withDayDividers(messages: IgMessage[], now: Date = new Date()): DirectRow[] {
  const rows: DirectRow[] = [];
  let lastDay = '';
  for (const m of messages) {
    const day = dayjs(m.sentAt).format('YYYY-MM-DD');
    if (day !== lastDay) {
      rows.push({ kind: 'day', key: `day-${day}`, label: dayLabel(m.sentAt, now) });
      lastDay = day;
    }
    rows.push({ kind: 'message', key: m.id, message: m });
  }
  return rows;
}

/**
 * Предупреждение над полем ответа. Instagram даёт ответить в течение суток после сообщения
 * клиента, с меткой «живой сотрудник» — до 7 дней, позже — только когда клиент напишет снова
 */
export function windowNotice(window: IgReplyWindow, lastIncomingAt: string | null): string | null {
  if (window === 'open') return null;
  if (window === 'humanAgent' && lastIncomingAt) {
    const until = dayjs(lastIncomingAt).add(7, 'day').locale('ru').format('D MMMM HH:mm');
    return `Клиент писал больше суток назад — ответить можно до ${until}`;
  }
  return 'Клиент писал больше 7 дней назад: Instagram не даёт ответить, пока он не напишет снова';
}

/** Последнее сообщение клиента — по нему понятно, есть ли что отмечать прочитанным */
export function lastIncomingId(messages: IgMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) if (!messages[i].fromUs) return messages[i].id;
  return null;
}

/**
 * Под каким сообщением писать «Просмотрено»: под последним нашим, если клиент прочитал его
 * (как в Instagram — только под последним). Последнее слово за клиентом — метки нет
 */
export function seenMessageId(messages: IgMessage[], clientSeenAt: string | null): string | null {
  const last = messages[messages.length - 1];
  if (!clientSeenAt || !last?.fromUs) return null;
  return new Date(last.sentAt).getTime() <= new Date(clientSeenAt).getTime() ? last.id : null;
}

/** Предложенная нейросетью запись одной строкой: «Иван, Audi A6 2012 — 10.12 в 10:00: Линзы» */
export function bookingLine(b: { clientName: string; car: string; date: string; time: string; services: string[] }): string {
  const [y, m, d] = b.date.split('-');
  const when = y && m && d ? `${d}.${m} в ${b.time}` : `${b.date} ${b.time}`;
  return `${b.clientName}, ${b.car} — ${when}${b.services.length ? `: ${b.services.join(', ')}` : ''}`;
}

import { describe, expect, it } from 'vitest';
import type { IgMessage } from '@/api/instagram.api';
import {
  bookingLine, dialogPreview, dialogTime, dialogTitle, lastIncomingId, seenMessageId, windowNotice, withDayDividers,
} from './direct.utils';

const msg = (id: string, sentAt: string, fromUs = false): IgMessage => ({
  id, mid: id, fromUs, text: id, attachments: null, sentAt, sentByName: null, byAi: false,
});

describe('dialogTitle', () => {
  it('имя, иначе @username, иначе заглушка', () => {
    expect(dialogTitle({ name: 'Дарья', username: 'd' })).toBe('Дарья');
    expect(dialogTitle({ name: ' ', username: 'd' })).toBe('@d');
    expect(dialogTitle({ name: null, username: null })).toBe('Собеседник Instagram');
  });
});

describe('dialogPreview', () => {
  it('наше — с «Вы:», вложение без текста — «Вложение»', () => {
    expect(dialogPreview({ lastText: 'Привет', lastFromUs: true, lastHasAttachments: false })).toBe('Вы: Привет');
    expect(dialogPreview({ lastText: null, lastFromUs: false, lastHasAttachments: true })).toBe('Вложение');
  });
});

describe('dialogTime', () => {
  const now = new Date(2026, 11, 9, 15, 0);
  it('сегодня — часы, вчера — «вчера», раньше — дата', () => {
    expect(dialogTime(new Date(2026, 11, 9, 9, 5).toISOString(), now)).toBe('09:05');
    expect(dialogTime(new Date(2026, 11, 8, 23, 0).toISOString(), now)).toBe('вчера');
    expect(dialogTime(new Date(2025, 0, 2).toISOString(), now)).toBe('02.01.2025');
  });
});

describe('withDayDividers', () => {
  it('разделитель перед первым сообщением каждого дня', () => {
    const now = new Date(2026, 11, 9, 15, 0);
    const rows = withDayDividers([
      msg('a', new Date(2026, 11, 8, 10).toISOString()),
      msg('b', new Date(2026, 11, 8, 11).toISOString()),
      msg('c', new Date(2026, 11, 9, 10).toISOString()),
    ], now);
    expect(rows.map(r => (r.kind === 'day' ? r.label : r.message.id))).toEqual(['Вчера', 'a', 'b', 'Сегодня', 'c']);
  });
});

describe('windowNotice', () => {
  it('в первые сутки — без предупреждения', () => {
    expect(windowNotice('open', '2026-12-09T10:00:00Z')).toBeNull();
    expect(windowNotice('humanAgent', '2026-12-01T10:00:00Z')).toMatch(/до /);
    expect(windowNotice('closed', null)).toMatch(/7 дней/);
  });
});

describe('lastIncomingId', () => {
  it('последнее сообщение клиента, наши пропускаются', () => {
    expect(lastIncomingId([msg('a', '2026-12-09T10:00:00Z'), msg('b', '2026-12-09T11:00:00Z', true)])).toBe('a');
    expect(lastIncomingId([msg('b', '2026-12-09T11:00:00Z', true)])).toBeNull();
  });
});

describe('seenMessageId', () => {
  const ours = msg('b', '2026-12-09T11:00:00Z', true);
  it('под последним нашим, если клиент прочитал его', () => {
    expect(seenMessageId([msg('a', '2026-12-09T10:00:00Z'), ours], '2026-12-09T11:00:05Z')).toBe('b');
    expect(seenMessageId([msg('a', '2026-12-09T10:00:00Z'), ours], '2026-12-09T10:30:00Z')).toBeNull();
    expect(seenMessageId([ours], null)).toBeNull();
  });
  it('последнее слово за клиентом — метки нет', () => {
    expect(seenMessageId([ours, msg('c', '2026-12-09T12:00:00Z')], '2026-12-09T13:00:00Z')).toBeNull();
  });
});

describe('bookingLine', () => {
  it('имя, машина, дата и услуги', () => {
    expect(bookingLine({ clientName: 'Иван', car: 'Audi A6 2012', date: '2026-12-10', time: '10:00', services: ['Линзы'] }))
      .toBe('Иван, Audi A6 2012 — 10.12 в 10:00: Линзы');
  });
});

import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { fetchErrorCause, graphErrorMessage, isRetryableFetchError, matchSentEcho, parseWebhook, replyWindow, sendMessageBody, verifySignature } from './instagram.logic';

const sign = (body: Buffer, secret: string) => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

describe('verifySignature', () => {
  const body = Buffer.from('{"object":"instagram"}');

  it('принимает подпись любым из секретов', () => {
    expect(verifySignature(body, sign(body, 'b'), ['a', 'b'])).toBe(true);
  });

  it('отклоняет чужую подпись, пустую и без секретов', () => {
    expect(verifySignature(body, sign(body, 'x'), ['a'])).toBe(false);
    expect(verifySignature(body, undefined, ['a'])).toBe(false);
    expect(verifySignature(body, 'sha256=zz', ['a'])).toBe(false);
    expect(verifySignature(body, sign(body, 'a'), [])).toBe(false);
  });

  it('подпись другого тела не подходит', () => {
    expect(verifySignature(Buffer.from('{}'), sign(body, 'a'), ['a'])).toBe(false);
  });
});

describe('parseWebhook', () => {
  const wrap = (messaging: unknown[]) => ({ object: 'instagram', entry: [{ id: 'ME', time: 1, messaging }] });

  it('сообщение клиента: собеседник — отправитель', () => {
    const [e] = parseWebhook(wrap([{
      sender: { id: 'CLIENT' }, recipient: { id: 'ME' }, timestamp: 1765000000000,
      message: { mid: 'm1', text: 'Сколько стоит полировка фар?' },
    }]));
    expect(e).toEqual({
      kind: 'message', mid: 'm1', igUserId: 'CLIENT', fromUs: false,
      text: 'Сколько стоит полировка фар?', attachments: [], sentAt: new Date(1765000000000),
    });
  });

  it('прочитано: собеседник — тот, кто прочитал, время — по событию', () => {
    const [e] = parseWebhook(wrap([{
      sender: { id: 'CLIENT' }, recipient: { id: 'ME' }, timestamp: 1765000000000, read: { mid: 'm9' },
    }]));
    expect(e).toEqual({ kind: 'seen', igUserId: 'CLIENT', mid: 'm9', at: new Date(1765000000000) });
  });

  it('наш ответ (echo): собеседник — получатель', () => {
    const [e] = parseWebhook(wrap([{
      sender: { id: 'ME' }, recipient: { id: 'CLIENT' }, timestamp: 1,
      message: { mid: 'm2', text: 'Здравствуйте!', is_echo: true },
    }]));
    expect(e).toMatchObject({ kind: 'message', igUserId: 'CLIENT', fromUs: true });
  });

  it('фото без текста', () => {
    const [e] = parseWebhook(wrap([{
      sender: { id: 'CLIENT' }, recipient: { id: 'ME' }, timestamp: 1,
      message: { mid: 'm3', attachments: [{ type: 'image', payload: { url: 'https://cdn/x.jpg' } }] },
    }]));
    expect(e).toMatchObject({ text: null, attachments: [{ type: 'image', url: 'https://cdn/x.jpg' }] });
  });

  it('удалённое сообщение', () => {
    expect(parseWebhook(wrap([{ sender: { id: 'CLIENT' }, message: { mid: 'm4', is_deleted: true } }])))
      .toEqual([{ kind: 'deleted', mid: 'm4' }]);
  });

  it('тестовое событие из кабинета Meta (changes, секунды строкой)', () => {
    const [e] = parseWebhook({ object: 'instagram', entry: [{ id: '0', time: 1, changes: [{
      field: 'messages',
      value: { sender: { id: '12334' }, recipient: { id: '23245' }, timestamp: '1527459824', message: { mid: 'random_mid', text: 'random_text' } },
    }] }] });
    expect(e).toMatchObject({ kind: 'message', mid: 'random_mid', igUserId: '12334', text: 'random_text', sentAt: new Date(1527459824000) });
  });

  it('комментарии и другие поля changes пропускает', () => {
    expect(parseWebhook({ object: 'instagram', entry: [{ changes: [{ field: 'comments', value: { id: 'c1', text: 'класс' } }] }] })).toEqual([]);
  });

  it('пропускает реакции, чужие объекты и мусор', () => {
    expect(parseWebhook(wrap([{ sender: { id: 'CLIENT' }, reaction: { mid: 'm1', action: 'react' } }, null, { message: {} }]))).toEqual([]);
    expect(parseWebhook(wrap([{ read: { mid: 'm1' } }]))).toEqual([]);
    expect(parseWebhook({ object: 'page', entry: [] })).toEqual([]);
    expect(parseWebhook(null)).toEqual([]);
  });
});

describe('replyWindow', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  const ago = (h: number) => new Date(now.getTime() - h * 3600_000);

  it('сутки — обычный ответ, до 7 дней — HUMAN_AGENT, дальше и без сообщений клиента — нельзя', () => {
    expect(replyWindow(ago(1), now)).toBe('open');
    expect(replyWindow(ago(24), now)).toBe('open');
    expect(replyWindow(ago(25), now)).toBe('humanAgent');
    expect(replyWindow(ago(7 * 24), now)).toBe('humanAgent');
    expect(replyWindow(ago(7 * 24 + 1), now)).toBe('closed');
    expect(replyWindow(null, now)).toBe('closed');
  });
});

describe('sendMessageBody', () => {
  it('метка HUMAN_AGENT только вне суток', () => {
    expect(sendMessageBody('42', 'Привет', 'open')).toEqual({ recipient: { id: '42' }, message: { text: 'Привет' } });
    expect(sendMessageBody('42', 'Привет', 'humanAgent')).toMatchObject({ messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' });
  });
});

describe('graphErrorMessage', () => {
  it('берёт понятный пользователю текст, если он есть', () => {
    expect(graphErrorMessage({ error: { message: '(#100) x', error_user_msg: 'Понятно' } })).toBe('Понятно');
    expect(graphErrorMessage({ error: { message: '(#100) x' } })).toBe('(#100) x');
    expect(graphErrorMessage({})).toBeNull();
    expect(graphErrorMessage(null)).toBeNull();
  });
});

describe('matchSentEcho', () => {
  const at = (s: number) => new Date(Date.UTC(2026, 11, 9, 12, 0, s));

  it('тот же текст в пределах двух минут — самый ранний ответ', () => {
    const a = { id: 'a', text: 'ок', sentAt: at(10) };
    const b = { id: 'b', text: 'ок', sentAt: at(20) };
    expect(matchSentEcho([b, a], { text: 'ок', sentAt: at(9) })).toBe(a);
  });

  it('другой текст или давно — не то сообщение', () => {
    const a = { id: 'a', text: 'ок', sentAt: at(10) };
    expect(matchSentEcho([a], { text: 'да', sentAt: at(10) })).toBeNull();
    expect(matchSentEcho([a], { text: 'ок', sentAt: new Date(at(10).getTime() + 3 * 60_000) })).toBeNull();
  });
});

describe('isRetryableFetchError / fetchErrorCause', () => {
  const netError = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } });

  it('обрыв соединения — повторяем, причина в журнал', () => {
    expect(isRetryableFetchError(netError('UND_ERR_SOCKET'))).toBe(true);
    expect(fetchErrorCause(netError('ECONNRESET'))).toBe('ECONNRESET');
  });

  it('таймаут и прочие ошибки — без повтора', () => {
    expect(isRetryableFetchError(new DOMException('timeout', 'TimeoutError'))).toBe(false);
    expect(isRetryableFetchError(new Error('fetch failed'))).toBe(false);
    expect(isRetryableFetchError('fetch failed')).toBe(false);
    expect(fetchErrorCause(new Error('x'))).toBeNull();
  });
});

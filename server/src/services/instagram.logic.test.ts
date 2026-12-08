import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { parseWebhook, verifySignature } from './instagram.logic';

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

  it('пропускает прочитано, реакции, чужие объекты и мусор', () => {
    expect(parseWebhook(wrap([{ sender: { id: 'CLIENT' }, read: { mid: 'm1' } }, null, { message: {} }]))).toEqual([]);
    expect(parseWebhook({ object: 'page', entry: [] })).toEqual([]);
    expect(parseWebhook(null)).toEqual([]);
  });
});

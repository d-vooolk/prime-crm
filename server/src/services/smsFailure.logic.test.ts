import { describe, expect, it } from 'vitest';
import { smsFailureNotice } from './smsFailure.logic';

describe('smsFailureNotice', () => {
  it('сбой аккаунта — один общий ключ для всех записей', () => {
    const a = smsFailureNotice('Требуется оплата (превышен лимит: sendSMS)', 'r1', 'Иван');
    const b = smsFailureNotice('Требуется оплата (превышен лимит: sendSMS)', 'r2', 'Пётр');
    expect(a.key).toBe(b.key);
    expect(a.url).toBe('/settings?tab=sms');
  });

  it('неправильный номер — по записи, со ссылкой на неё', () => {
    const n = smsFailureNotice('неправильный номер телефона', 'r1', 'Иван');
    expect(n.key).toBe('record:r1');
    expect(n.url).toBe('/schedule?record=r1');
    expect(n.body).toContain('Иван');
  });

  it('прочее — общий ключ', () => {
    expect(smsFailureNotice('sms.by не ответил', 'r1', 'Иван').key).toBe('other');
  });
});

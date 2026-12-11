import { describe, it, expect } from 'vitest';
import {
  normalizeLoginPhone, formatLoginPhone, loginSmsText, generateCode, hashCode, codeMatches, canSendCode,
  reserveAttempt, lockedUntil, waitText, LOCK_MS, PHONE_MAX_FAILURES, PHONE_CODES_PER_HOUR, IP_CODES_PER_HOUR,
} from './phoneLogin.logic';

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);

describe('normalizeLoginPhone', () => {
  it('приводит разные записи номера к 375XXXXXXXXX', () => {
    expect(normalizeLoginPhone('+375 (29) 123-45-67')).toBe('375291234567');
    expect(normalizeLoginPhone('80291234567')).toBe('375291234567');
    expect(normalizeLoginPhone('291234567')).toBe('375291234567');
  });
  it('не белорусский или короткий номер — null', () => {
    expect(normalizeLoginPhone('+7 916 123-45-67')).toBeNull();
    expect(normalizeLoginPhone('12345')).toBeNull();
    expect(normalizeLoginPhone('')).toBeNull();
  });
});

describe('formatLoginPhone', () => {
  it('форматирует номер', () => {
    expect(formatLoginPhone('375291234567')).toBe('+375 (29) 123-45-67');
  });
});

describe('коды', () => {
  it('6 цифр', () => {
    for (let i = 0; i < 20; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });
  it('сверяются с хешем только для своего номера', () => {
    const hash = hashCode('375291234567', '123456');
    expect(codeMatches('375291234567', '123456', hash)).toBe(true);
    expect(codeMatches('375291234567', ' 123456 ', hash)).toBe(true);
    expect(codeMatches('375291234567', '123457', hash)).toBe(false);
    expect(codeMatches('375291234568', '123456', hash)).toBe(false);
  });
});

describe('canSendCode', () => {
  it('повтор — не раньше чем через минуту', () => {
    const r = canSendCode([new Date(NOW - 20_000)], 0, NOW);
    expect(r).toEqual({ ok: false, error: expect.any(String), retryIn: 40 });
  });
  it('не больше кодов в час на номер и на IP', () => {
    const sends = Array.from({ length: PHONE_CODES_PER_HOUR }, (_, i) => new Date(NOW - (i + 2) * 60_000));
    expect(canSendCode(sends, 0, NOW).ok).toBe(false);
    expect(canSendCode([], IP_CODES_PER_HOUR, NOW).ok).toBe(false);
  });
  it('старые отправки не мешают', () => {
    const old = Array.from({ length: 10 }, () => new Date(NOW - 2 * 60 * 60_000));
    expect(canSendCode(old, 0, NOW)).toEqual({ ok: true });
  });
});

describe('reserveAttempt', () => {
  it('третья неудача закрывает вход на сутки', () => {
    let s = reserveAttempt(null, PHONE_MAX_FAILURES, NOW);
    s = reserveAttempt(s, PHONE_MAX_FAILURES, NOW + 1000);
    expect(lockedUntil(s, NOW + 1000)).toBeNull();
    s = reserveAttempt(s, PHONE_MAX_FAILURES, NOW + 2000);
    expect(s.failures).toBe(3);
    expect(lockedUntil(s, NOW + 2000)?.getTime()).toBe(NOW + 2000 + LOCK_MS);
    expect(lockedUntil(s, NOW + 2000 + LOCK_MS + 1)).toBeNull();
  });
  it('после блокировки счёт начинается заново', () => {
    const locked = { failures: 3, lastFailureAt: new Date(NOW - LOCK_MS - 5), lockedUntil: new Date(NOW - 5) };
    expect(reserveAttempt(locked, PHONE_MAX_FAILURES, NOW).failures).toBe(1);
  });
  it('неудачи старше суток забываются', () => {
    const old = { failures: 2, lastFailureAt: new Date(NOW - LOCK_MS - 1), lockedUntil: null };
    expect(reserveAttempt(old, PHONE_MAX_FAILURES, NOW).failures).toBe(1);
  });
});

describe('waitText', () => {
  it('часы и минуты', () => {
    expect(waitText(new Date(NOW + LOCK_MS), NOW)).toBe('24 ч');
    expect(waitText(new Date(NOW + 15 * 60_000), NOW)).toBe('15 мин');
  });
});

describe('loginSmsText', () => {
  it('последняя строка — домен и код для автозаполнения', () => {
    expect(loginSmsText('123456', 'https://crm.prime-auto.by')).toBe('Код входа в Prime CRM: 123456\n\n@crm.prime-auto.by #123456');
  });
  it('локально — без домена', () => {
    expect(loginSmsText('123456', 'http://localhost:3000')).toBe('Код входа в Prime CRM: 123456');
  });
});

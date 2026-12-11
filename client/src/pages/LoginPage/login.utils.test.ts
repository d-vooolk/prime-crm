import { describe, it, expect } from 'vitest';
import { greetingName, isFullPhone, normalizeCode } from './login.utils';

describe('isFullPhone', () => {
  it('полный номер по маске', () => {
    expect(isFullPhone('+375 (29) 123-45-67')).toBe(true);
  });
  it('недонабранный номер', () => {
    expect(isFullPhone('+375 (29) 123-45')).toBe(false);
    expect(isFullPhone('+375 ')).toBe(false);
  });
});

describe('normalizeCode', () => {
  it('оставляет только цифры и режет по длине', () => {
    expect(normalizeCode(' 12-34 567', 6)).toBe('123456');
  });
});

describe('greetingName', () => {
  it('имя из ФИО', () => {
    expect(greetingName('Иванов Иван Иванович')).toBe('Иван');
    expect(greetingName('Петров Пётр')).toBe('Пётр');
  });
  it('одно слово — как есть', () => {
    expect(greetingName('Администратор')).toBe('Администратор');
  });
});

import { describe, expect, it } from 'vitest';
import { callLabel, formatCallDuration, formatCallPhone } from './calls';

describe('звонки', () => {
  it('номер', () => {
    expect(formatCallPhone('375291234567')).toBe('+375 (29) 123-45-67');
    expect(formatCallPhone('79101234567')).toBe('+79101234567');
    expect(formatCallPhone('')).toBe('Скрытый номер');
  });
  it('длительность', () => {
    expect(formatCallDuration(45)).toBe('0:45');
    expect(formatCallDuration(723)).toBe('12:03');
    expect(formatCallDuration(3723)).toBe('1:02:03');
  });
  it('любой несостоявшийся входящий — пропущенный', () => {
    expect(callLabel('IN', 'CANCEL')).toBe('Пропущенный');
    expect(callLabel('OUT', 'BUSY')).toBe('Занято');
  });
});

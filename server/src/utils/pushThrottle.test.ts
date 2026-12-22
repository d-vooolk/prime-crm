import { describe, expect, it } from 'vitest';
import { createThrottle } from './pushThrottle';

describe('createThrottle', () => {
  it('пропускает раз в период, ключи независимы', () => {
    const t = createThrottle();
    expect(t.allow('a', 1000, 0)).toBe(true);
    expect(t.allow('a', 1000, 999)).toBe(false);
    expect(t.allow('b', 1000, 999)).toBe(true);
    expect(t.allow('a', 1000, 1000)).toBe(true);
  });
});

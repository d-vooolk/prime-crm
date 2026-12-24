import { describe, expect, it } from 'vitest';
import { MAX_PULL, pullIntent, pullOffset } from './pullRefresh.logic';

describe('pullIntent', () => {
  it('вниз — обновление, вверх и вбок — нет', () => {
    expect(pullIntent(2, 20)).toBe('pull');
    expect(pullIntent(0, -20)).toBe('other');
    expect(pullIntent(20, 18)).toBe('other');
  });

  it('палец почти не сдвинулся — ждём', () => {
    expect(pullIntent(1, 3)).toBe('wait');
  });
});

describe('pullOffset', () => {
  it('медленнее пальца, не дальше предела и не вверх', () => {
    expect(pullOffset(100)).toBe(45);
    expect(pullOffset(1000)).toBe(MAX_PULL);
    expect(pullOffset(-50)).toBe(0);
  });
});

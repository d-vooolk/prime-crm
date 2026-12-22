import { describe, expect, it } from 'vitest';
import { BytesCache } from './bytesCache';

describe('BytesCache', () => {
  it('вытесняет то, к чему дольше не обращались', () => {
    const cache = new BytesCache<string>(100);
    cache.set('a', 'A', 40);
    cache.set('b', 'B', 40);
    cache.get('a');
    cache.set('c', 'C', 40);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('A');
    expect(cache.get('c')).toBe('C');
  });

  it('слишком большое не хранит и остальное не выбрасывает', () => {
    const cache = new BytesCache<string>(100);
    cache.set('a', 'A', 40);
    cache.set('big', 'X', 101);
    expect(cache.get('big')).toBeUndefined();
    expect(cache.get('a')).toBe('A');
  });

  it('повторная запись не считается дважды', () => {
    const cache = new BytesCache<string>(100);
    cache.set('a', 'A1', 60);
    cache.set('a', 'A2', 60);
    cache.set('b', 'B', 40);
    expect(cache.get('a')).toBe('A2');
    expect(cache.get('b')).toBe('B');
  });
});

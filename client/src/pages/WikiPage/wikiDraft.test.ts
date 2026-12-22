import { describe, expect, it } from 'vitest';
import { clearAllDrafts, draftKey, readDraft, writeDraft } from './wikiDraft';

function fakeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: i => [...map.keys()][i] ?? null,
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: k => { map.delete(k); },
    clear: () => map.clear(),
  };
}

const KEY = draftKey('u1', 'bmw/x5/e70', null);
const DAY = 24 * 60 * 60 * 1000;

describe('черновик вики', () => {
  it('возвращает несохранённый текст вместе с исходным', () => {
    const s = fakeStorage();
    writeDraft(s, KEY, 'новый', 'старый', 1000);
    expect(readDraft(s, KEY, 'старый', 2000)).toEqual({ text: 'новый', base: 'старый', at: 1000 });
  });

  it('вернули исходный текст — черновика нет', () => {
    const s = fakeStorage();
    writeDraft(s, KEY, 'новый', 'старый');
    writeDraft(s, KEY, 'старый', 'старый');
    expect(s.length).toBe(0);
  });

  it('уже сохранённый и старый черновики не предлагаются и удаляются', () => {
    const s = fakeStorage();
    writeDraft(s, KEY, 'новый', 'старый', 0);
    expect(readDraft(s, KEY, 'новый', DAY)).toBeNull();
    expect(s.length).toBe(0);
    writeDraft(s, KEY, 'новый', 'старый', 0);
    expect(readDraft(s, KEY, 'старый', 31 * DAY)).toBeNull();
  });

  it('испорченная запись не мешает', () => {
    const s = fakeStorage();
    s.setItem(KEY, '{');
    expect(readDraft(s, KEY, '')).toBeNull();
  });

  it('у другого пользователя и раздела — свой черновик; выход убирает только черновики', () => {
    const s = fakeStorage();
    writeDraft(s, KEY, 'новый', '');
    s.setItem('theme', 'dark');
    expect(readDraft(s, draftKey('u2', 'bmw/x5/e70', null), '')).toBeNull();
    expect(readDraft(s, draftKey('u1', 'bmw/x5/e70', 'sec'), '')).toBeNull();
    clearAllDrafts(s);
    expect(readDraft(s, KEY, '')).toBeNull();
    expect(s.getItem('theme')).toBe('dark');
  });
});

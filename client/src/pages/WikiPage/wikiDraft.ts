/**
 * Черновик раздела вики на устройстве: переключили машину, закрыли страницу или приложение —
 * несохранённый текст не пропадает и возвращается при следующем открытии раздела.
 */

export interface WikiDraft {
  text: string;
  /** Текст раздела, с которого начали править: по нему сервер замечает чужие изменения */
  base: string;
  at: number;
}

const PREFIX = 'prime-wiki-draft:';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/** Ключ черновика — свой у каждого пользователя: на общем компьютере чужой текст не подставится */
export const draftKey = (userId: string, carKey: string, sectionId: string | null) =>
  `${PREFIX}${userId}:${carKey}/${sectionId ?? 'general'}`;

/** Сохранить черновик; текст вернули к исходному — черновик не нужен */
export function writeDraft(storage: DraftStorage, key: string, text: string, base: string, now = Date.now()) {
  try {
    if (text === base) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify({ text, base, at: now } satisfies WikiDraft));
  } catch {
    // Хранилище переполнено или запрещено — работаем без черновика
  }
}

export function clearDraft(storage: DraftStorage, key: string) {
  try {
    storage.removeItem(key);
  } catch {
    // Хранилище запрещено — черновика там и не было
  }
}

/** Черновик, который стоит вернуть: не старый и отличается от того, что уже в карточке */
export function readDraft(storage: DraftStorage, key: string, content: string, now = Date.now()): WikiDraft | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<WikiDraft>;
    const usable = typeof draft.text === 'string' && typeof draft.base === 'string' && typeof draft.at === 'number'
      && now - draft.at < MAX_AGE_MS && draft.text !== content;
    if (usable) return draft as WikiDraft;
    storage.removeItem(key);
  } catch {
    // Испорченный черновик или запрещённое хранилище
  }
  return null;
}

/** Выход из аккаунта: на устройстве не остаётся ничьих черновиков */
export function clearAllDrafts(storage: DraftStorage) {
  try {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    keys.filter((k): k is string => !!k?.startsWith(PREFIX)).forEach(k => storage.removeItem(k));
  } catch {
    // Хранилище запрещено
  }
}

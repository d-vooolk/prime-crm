/**
 * Защита от затирания чужих изменений в вики. Клиент присылает, какую версию он видел; раньше этих
 * полей не было — без них (старая вкладка, магазин vdf.by) проверка не выполняется.
 */

export const SECTION_CHANGED = 'Раздел изменили, пока вы писали. Ваш текст не сохранён — сверьте его с новой версией';
export const REVISION_CHANGED = 'Автор изменил правку, пока она была открыта. Посмотрите новую версию';

const normalize = (text: string) => text.replace(/\r\n/g, '\n');

/** Текст сохраняют поверх чужих изменений: сейчас не то, с чего начинали, и не то, что сохраняют */
export function contentConflict(current: string, next: string, base: string | undefined): boolean {
  if (base === undefined) return false;
  return current !== normalize(base) && current !== normalize(next);
}

/** Правку изменили после того, как её открыл проверяющий */
export function isStaleVersion(updatedAt: Date, seenAt: string | undefined): boolean {
  return seenAt !== undefined && updatedAt.getTime() !== new Date(seenAt).getTime();
}

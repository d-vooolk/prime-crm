/**
 * Есть ли на экране несохранённый ввод. Значение поля запоминается, когда в него вошли; стало другим —
 * ввод не сохранён. Успешное сохранение (http.ts) принимает текущие значения за исходные.
 * Поиск не считается: терять в нём нечего
 */
const initial = new Map<Element, string>();

/** Класс окна, где ввод уже есть, а поля с экрана ушли (шаги окна записи) */
export const UNSAVED_CLASS = 'js-unsaved';

function fieldOf(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  const select = target.closest('.ant-select');
  if (select) return select;
  if (target instanceof HTMLTextAreaElement) return target;
  if (!(target instanceof HTMLInputElement) || target.type === 'search') return null;
  return /поиск|найти/i.test(target.placeholder) ? null : target;
}

function valueOf(el: Element): string {
  if (el instanceof HTMLInputElement) return el.type === 'checkbox' || el.type === 'radio' ? String(el.checked) : el.value;
  if (el instanceof HTMLTextAreaElement) return el.value;
  // Выбранное значение, без текста поиска по списку
  return [...el.querySelectorAll('.ant-select-selection-item')].map(i => i.textContent).join('|');
}

export function hasUnsavedInput(container: Element): boolean {
  if (container.classList.contains(UNSAVED_CLASS) || container.querySelector(`.${UNSAVED_CLASS}`)) return true;
  for (const [el, value] of initial) {
    if (!el.isConnected) initial.delete(el);
    else if (container.contains(el) && valueOf(el) !== value) return true;
  }
  return false;
}

/** Окна и формы с кнопкой «Сохранить»: выбор из списка и переключатели в них — тоже ввод */
const FORMS = '.ant-modal, .ant-drawer, [data-unsaved-guard], form';

/** Переключатель, список, дата: прямо на странице это фильтр, терять в нём нечего */
const isChoice = (el: Element) => !!el.closest('.ant-select, .ant-picker')
  || (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox'));

/** Потеряется ли введённое, если перезапустить приложение. Выбранные фильтры страницы не считаются */
export function hasUnsavedWork(): boolean {
  if (document.querySelector(`.${UNSAVED_CLASS}`)) return true;
  for (const [el, value] of initial) {
    if (!el.isConnected) initial.delete(el);
    else if (valueOf(el) !== value && (!isChoice(el) || el.closest(FORMS))) return true;
  }
  return false;
}

/** Сохранили — то, что сейчас в полях, больше не потеряется */
export function markInputSaved(): void {
  for (const el of initial.keys()) {
    if (el.isConnected) initial.set(el, valueOf(el));
    else initial.delete(el);
  }
}

export function installUnsavedInput(): void {
  document.addEventListener('focusin', e => {
    const el = fieldOf(e.target);
    if (el && !initial.has(el)) initial.set(el, valueOf(el));
  }, true);
}

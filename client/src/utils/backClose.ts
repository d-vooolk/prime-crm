import { isMarked, popAction, withMark, withoutMark } from './backClose.logic';
import { hasUnsavedInput, installUnsavedInput, markInputSaved } from './unsavedInput';

/**
 * «Назад» (свайп на iPhone, кнопка Android и браузера) закрывает верхнее окно, а не уводит со страницы, —
 * во всём приложении сразу, новым окнам ничего добавлять не нужно. Раньше окна не попадали в историю,
 * и свайп на карточке клиента открывал список настроек, а введённое терялось.
 *
 * Открылось окно (Modal, Drawer, просмотр фото antd или элемент с data-back-close) — в историю добавляется
 * запись с тем же адресом. «Назад» снимает её, и закрывается верхнее окно; закрыли крестиком — запись
 * убирается сама. Роутер этих шагов не видит: ставится до него (main.tsx).
 *
 * Несохранённый ввод (utils/unsavedInput) — сначала вопрос. На самой странице так защищены блоки
 * с data-unsaved-guard, в том числе при переходе по меню.
 */

type Confirm = (options: { title: string; okText: string; onOk: () => void }) => void;
let confirm: Confirm | null = null;
/** Окно вопроса — из контекста antd (components/BackGuard), иначе без темы */
export function setBackConfirm(fn: Confirm | null): void {
  confirm = fn;
}

const SYNC_DELAY_MS = 30;
/** Дольше любой анимации закрытия antd */
const HIDE_MS = 600;
const OVERLAYS = '.ant-modal-wrap, .ant-drawer-open, .ant-image-preview-wrap, [data-back-close]';

function isOpen(el: HTMLElement): boolean {
  if (el.matches('.ant-drawer-inline') || !el.isConnected || getComputedStyle(el).display === 'none') return false;
  // Уже закрывается: доигрывает анимация
  return !el.querySelector(':scope > [class*="-leave"]');
}

/** Открытые окна, верхнее — последнее */
function openOverlays(): HTMLElement[] {
  const z = (el: HTMLElement) => Number(getComputedStyle(el).zIndex) || 0;
  return [...document.querySelectorAll<HTMLElement>(OVERLAYS)].filter(isOpen)
    .map((el, order) => ({ el, order, z: z(el) }))
    .sort((a, b) => a.z - b.z || a.order - b.order)
    .map(o => o.el);
}

/** Закрыть так же, как крестиком. Незакрываемое окно (идёт процесс) останется открытым */
function closeOverlay(el: HTMLElement): void {
  if (el.matches('[data-back-close]')) { el.click(); return; }
  if (el.matches('.ant-image-preview-wrap')) {
    const buttons = document.querySelectorAll<HTMLElement>('.ant-image-preview-close');
    buttons[buttons.length - 1]?.click();
    return;
  }
  const button = el.querySelector<HTMLElement>('.ant-modal-close, .ant-drawer-close');
  if (button) { button.click(); return; }
  // Без крестика (вопросы «Удалить?») — как клавиша Esc
  const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  Object.defineProperty(esc, 'keyCode', { get: () => 27 });
  Object.defineProperty(esc, 'which', { get: () => 27 });
  el.dispatchEvent(esc);
}

export function installBackClose(): void {
  installUnsavedInput();
  const { history } = window;
  const nativePush = history.pushState.bind(history);
  const nativeReplace = history.replaceState.bind(history);

  /** Запись истории, на которой мы сейчас: после «Назад» её уже не прочитать */
  let current = { state: history.state as unknown, url: window.location.href };
  /** history.back() вызвали сами */
  let ownBack = false;
  /** Пользователь согласился уйти без сохранения */
  let leaving = false;
  let timer: number | undefined;

  const remember = () => { current = { state: history.state, url: window.location.href }; };

  history.pushState = (state, unused, url) => {
    // Переход из открытого окна («Открыть запись») занимает место его записи — лишнего шага назад не будет
    if (isMarked(history.state)) nativeReplace(state, unused, url);
    else nativePush(state, unused, url);
    remember();
    scheduleSync();
  };
  history.replaceState = (state, unused, url) => {
    nativeReplace(isMarked(history.state) ? withMark(state) : state, unused, url);
    remember();
  };

  const stepBack = () => { ownBack = true; history.back(); };

  function sync(): void {
    if (ownBack) return;
    const open = openOverlays().length > 0;
    const marked = isMarked(history.state);
    if (open && !marked) {
      nativePush(withMark(history.state), '');
      remember();
    } else if (!open && marked) {
      stepBack();
    } else if (!open && leaving) {
      leaving = false;
      markInputSaved();
      history.back();
    }
  }
  function scheduleSync(): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(sync, SYNC_DELAY_MS);
  }

  /** Вернулись на запись страницы под окном: адрес мог смениться, пока окно было открыто */
  const settle = () => {
    nativeReplace(withoutMark(current.state), '', current.url);
    remember();
    scheduleSync();
  };

  const closeTop = (el: HTMLElement, instant: boolean) => {
    // iPhone при свайпе сам показывает страницу без окна — без этого окно мелькнуло бы ещё раз
    const root = instant && window.matchMedia('(pointer: coarse)').matches
      ? el.closest<HTMLElement>('.ant-modal-root, .ant-image-preview-root, .ant-drawer') : null;
    root?.setAttribute('data-back-closing', '');
    closeOverlay(el);
    scheduleSync();
    if (!root) return;
    window.setTimeout(() => { if (isOpen(el)) root.removeAttribute('data-back-closing'); }, SYNC_DELAY_MS * 2);
    window.setTimeout(() => root.removeAttribute('data-back-closing'), HIDE_MS);
  };

  const pageDirty = () => {
    const guards = document.querySelectorAll('[data-unsaved-guard]');
    return !!confirm && [...guards].some(hasUnsavedInput);
  };

  window.addEventListener('popstate', e => {
    const overlays = openOverlays();
    const action = popAction({
      from: current.state, to: e.state, ownBack, overlayOpen: overlays.length > 0, pageDirty: !leaving && pageDirty(),
    });
    ownBack = false;
    if (action === 'route') { remember(); scheduleSync(); return; }
    // Роутер о своих шагах не узнаёт: страница та же
    e.stopImmediatePropagation();
    if (action === 'bounce') { stepBack(); return; }
    if (action === 'ask') {
      nativePush(current.state, '', current.url);
      confirm?.({ title: 'Уйти без сохранения?', okText: 'Уйти', onOk: () => { leaving = true; scheduleSync(); } });
      return;
    }
    settle();
    if (action !== 'close') return;
    const top = overlays[overlays.length - 1];
    if (confirm && !top.querySelector('.ant-modal-confirm') && hasUnsavedInput(top)) {
      confirm({ title: 'Закрыть без сохранения?', okText: 'Закрыть', onOk: () => closeTop(top, false) });
    } else {
      closeTop(top, true);
    }
  }, true);

  // Меню: ссылка в другой раздел, пока на странице есть несохранённое
  window.addEventListener('click', e => {
    const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('nav a[href]');
    if (!link || e.ctrlKey || e.metaKey || link.pathname === window.location.pathname || !pageDirty()) return;
    e.preventDefault();
    e.stopPropagation();
    confirm?.({ title: 'Уйти без сохранения?', okText: 'Уйти', onOk: () => { markInputSaved(); link.click(); } });
  }, true);

  new MutationObserver(scheduleSync).observe(document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'data-back-close'],
  });
}

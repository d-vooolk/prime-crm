/**
 * Жесты в просмотре фото antd (Image / Image.PreviewGroup) — во всём приложении сразу,
 * как в галерее карточки товара vdf.by (ProductPurchase.tsx):
 * - влево / вправо — лента фото едет за пальцем, отпустили дальше четверти экрана или
 *   взмахнули — доезжает до соседнего фото, иначе возвращается. Соседние кадры по бокам
 *   рисует components/PreviewStrip (imageRender группы); без него едет только текущее фото;
 * - вниз — фото уходит за пальцем и уменьшается, фон светлеет; дальше 90 px — закрыть.
 *
 * Касания слушаем на window в фазе захвата и не пускаем дальше: иначе rc-image сам
 * сдвигает фото под пальцем, а потом его резко сменяет следующее. Кнопки antd (закрыть,
 * стрелки) нажимаем сами. Пока фото увеличено щипком, жесты не трогаем — пальцем фото двигают.
 */

export type SwipeAction = 'close' | 'prev' | 'next' | null;

export interface SwipeMove {
  dx: number;
  dy: number;
  /** Длительность жеста, мс */
  dt: number;
  /** Ширина экрана, px */
  width: number;
}

/** Дрожание пальца при нажатии — ещё не жест */
const LOCK_DISTANCE = 10;
/** Насколько провести вниз, чтобы закрыть */
const CLOSE_DISTANCE = 90;
/** Какую часть экрана провести вбок, чтобы листнуть */
const SLIDE_COMMIT_SHARE = 0.25;
/** Быстрый взмах листает и с короткого движения, px/мс */
const SLIDE_FLICK_SPEED = 0.4;
/** Промежуток между соседними фото в ленте — тот же в PreviewStrip.module.scss */
export const SLIDE_GAP = 24;
const SLIDE_TRANSITION = 'transform 0.34s cubic-bezier(0.2, 0.8, 0.2, 1)';
const BACK_TRANSITION = 'transform 0.2s ease';
/** Если transitionend не пришёл (вкладку свернули) */
const SLIDE_FALLBACK_MS = 600;

/** Ось жеста — фиксируется, когда палец ушёл дальше LOCK_DISTANCE */
export function lockAxis(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.hypot(dx, dy) <= LOCK_DISTANCE) return null;
  return Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
}

/** Что сделать по итогам жеста, ось уже известна */
export function swipeAction(axis: 'x' | 'y', { dx, dy, dt, width }: SwipeMove): SwipeAction {
  if (axis === 'y') return dy > CLOSE_DISTANCE ? 'close' : null;
  const far = Math.abs(dx) > width * SLIDE_COMMIT_SHARE;
  const flick = Math.abs(dx) / Math.max(1, dt) > SLIDE_FLICK_SPEED && Math.abs(dx) > 20;
  if (!far && !flick) return null;
  return dx < 0 ? 'next' : 'prev';
}

/** Затемнение фона, пока фото тянут вниз: 1 → 0.22 */
export function maskOpacity(dy: number): number {
  return Math.max(0.22, 1 - Math.max(0, dy) / 450);
}

/** Фото, которое тянут вниз: уходит за пальцем и уменьшается до 85% */
export function dragDownTransform(dy: number): string {
  const y = Math.max(0, dy);
  return `translate3d(0, ${y}px, 0) scale(${Math.max(0.85, 1 - y / 1500)})`;
}

const PREFIX = 'ant-image-preview';

/** Последний (верхний) из открытых просмотров */
function lastOf<T extends Element>(selector: string): T | null {
  const all = document.querySelectorAll<T>(selector);
  return all.length ? all[all.length - 1] : null;
}

/** Фото увеличено щипком или кнопкой — тогда палец двигает фото, а не листает */
function isZoomed(img: HTMLElement | null): boolean {
  if (!img || !img.offsetWidth || !img.offsetHeight) return false;
  const rect = img.getBoundingClientRect();
  // Площадь не зависит от поворота на 90°
  const scale = Math.sqrt((rect.width * rect.height) / (img.offsetWidth * img.offsetHeight));
  return scale > 1.05;
}

const switchButton = (dir: 'prev' | 'next') => {
  const side = dir === 'prev' ? 'left' : 'right';
  return lastOf<HTMLElement>(`.${PREFIX}-switch-${side}:not(.${PREFIX}-switch-${side}-disabled)`);
};

export function installImagePreviewSwipe(): () => void {
  let start: { x: number; y: number; t: number } | null = null;
  let axis: 'x' | 'y' | null = null;
  let last = { x: 0, y: 0 };
  /** Что двигаем: лента PreviewStrip или, без неё, обёртка фото antd */
  let target: HTMLElement | null = null;
  let mask: HTMLElement | null = null;
  /** Лента доезжает до соседнего фото — новые касания ждут */
  let sliding = false;

  const clear = () => {
    start = null;
    axis = null;
    target = null;
    mask = null;
  };

  /** Вернуть фото на место плавно */
  const springBack = () => {
    if (target) {
      target.style.transition = BACK_TRANSITION;
      target.style.transform = '';
    }
    if (mask) {
      mask.style.transition = 'opacity 0.2s ease';
      mask.style.opacity = '';
    }
    clear();
  };

  const slideTo = (el: HTMLElement, dir: 'prev' | 'next') => {
    sliding = true;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener('transitionend', onEnd);
      // antd меняет фото, лента в ту же отрисовку встаёт на место — соседний кадр оказывается в центре
      switchButton(dir)?.click();
      el.style.transition = 'none';
      el.style.transform = '';
      sliding = false;
      // Свой переход antd у обёртки фото возвращаем, когда встали на место
      requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = ''; }));
    };
    const onEnd = (e: TransitionEvent) => { if (e.target === el) finish(); };
    el.addEventListener('transitionend', onEnd);
    el.style.transition = SLIDE_TRANSITION;
    el.style.transform = `translate3d(${(dir === 'next' ? -1 : 1) * (el.offsetWidth + SLIDE_GAP)}px, 0, 0)`;
    window.setTimeout(finish, SLIDE_FALLBACK_MS);
  };

  const onStart = (e: TouchEvent) => {
    if (start) springBack();
    const wrap = (e.target as Element | null)?.closest?.(`.${PREFIX}-wrap`);
    if (!wrap || e.touches.length !== 1 || sliding) return;
    if (isZoomed(wrap.querySelector<HTMLElement>(`.${PREFIX}-img`))) return;
    // rc-image сам сдвигает фото под одним пальцем — не пускаем ему касание
    e.stopPropagation();
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY, t: performance.now() };
    last = { x: t.clientX, y: t.clientY };
    target = wrap.querySelector<HTMLElement>('[data-preview-strip]')
      ?? wrap.querySelector<HTMLElement>(`.${PREFIX}-img-wrapper`);
    mask = lastOf<HTMLElement>(`.${PREFIX}-mask`);
  };

  const onMove = (e: TouchEvent) => {
    if (!start || !target) return;
    // Второй палец — это щипок: фото возвращаем, дальше работает rc-image
    if (e.touches.length !== 1) { springBack(); return; }
    e.stopPropagation();
    const t = e.touches[0];
    last = { x: t.clientX, y: t.clientY };
    const dx = last.x - start.x;
    const dy = last.y - start.y;
    axis ??= lockAxis(dx, dy);
    if (!axis) return;
    target.style.transition = 'none';
    if (axis === 'y') {
      target.style.transform = dragDownTransform(dy);
      if (mask) {
        mask.style.transition = 'none';
        mask.style.opacity = String(maskOpacity(dy));
      }
    } else {
      // Дальше листать некуда — фото тянется туго
      const blocked = !switchButton(dx < 0 ? 'next' : 'prev');
      target.style.transform = `translate3d(${blocked ? dx / 3 : dx}px, 0, 0)`;
    }
  };

  const onEnd = (e: TouchEvent) => {
    if (!start || !target) return;
    e.stopPropagation();
    if (!axis) { clear(); return; }
    const action = swipeAction(axis, {
      dx: last.x - start.x,
      dy: last.y - start.y,
      dt: performance.now() - start.t,
      width: window.innerWidth,
    });
    if (action === 'close') {
      const el = target;
      const m = mask;
      clear();
      lastOf<HTMLElement>(`.${PREFIX}-close`)?.click();
      // Просмотр закрывается своей анимацией — стили сбрасываем после неё, чтобы фото не прыгнуло в центр
      window.setTimeout(() => {
        el.style.transition = '';
        el.style.transform = '';
        if (m) { m.style.transition = ''; m.style.opacity = ''; }
      }, 400);
      return;
    }
    if (action && switchButton(action)) {
      const el = target;
      clear();
      slideTo(el, action);
      return;
    }
    springBack();
  };

  const onCancel = () => { if (start) springBack(); };

  const opts: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener('touchstart', onStart, opts);
  window.addEventListener('touchmove', onMove, opts);
  window.addEventListener('touchend', onEnd, opts);
  window.addEventListener('touchcancel', onCancel, opts);
  return () => {
    window.removeEventListener('touchstart', onStart, opts);
    window.removeEventListener('touchmove', onMove, opts);
    window.removeEventListener('touchend', onEnd, opts);
    window.removeEventListener('touchcancel', onCancel, opts);
  };
}

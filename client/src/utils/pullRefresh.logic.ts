/** Чистая логика жеста «потянуть вниз — обновить» (components/PullToRefresh) */

/** Сдвиг пальца, после которого понятно, куда он движется */
const DECIDE_PX = 6;
/** Спиннер идёт медленнее пальца и не дальше этого */
const RESISTANCE = 0.45;
export const MAX_PULL = 96;
/** Дальше этого — отпустили, и страница обновляется */
export const TRIGGER_PULL = 60;

/** Движение вниз — наш жест, вбок или вверх — нет, сдвиг ещё мал — ждём */
export function pullIntent(dx: number, dy: number): 'pull' | 'other' | 'wait' {
  if (Math.hypot(dx, dy) < DECIDE_PX) return 'wait';
  return dy > 0 && dy > Math.abs(dx) * 1.5 ? 'pull' : 'other';
}

export const pullOffset = (dy: number) => Math.min(MAX_PULL, Math.max(0, dy * RESISTANCE));

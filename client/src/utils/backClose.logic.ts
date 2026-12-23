/** Кнопка и свайп «Назад» — решения без DOM (utils/backClose.ts) */

/** Пометка записи истории, которую добавили под открытое окно */
export const OVERLAY_MARK = 'primeOverlay';

export type HistoryState = Record<string, unknown> | null;

export const isMarked = (state: unknown): boolean => !!(state as HistoryState)?.[OVERLAY_MARK];

export const withMark = (state: unknown): Record<string, unknown> => ({ ...(state as object | null), [OVERLAY_MARK]: true });

export function withoutMark(state: unknown): HistoryState {
  if (!isMarked(state)) return state as HistoryState;
  return Object.fromEntries(Object.entries(state as object).filter(([key]) => key !== OVERLAY_MARK));
}

const indexOf = (state: unknown): number | null => {
  const idx = (state as HistoryState)?.idx;
  return typeof idx === 'number' ? idx : null;
};

export type PopAction =
  /** Обычный переход — его обработает роутер */
  | 'route'
  /** Лишнюю запись истории убрали сами — страница не меняется */
  | 'settle'
  /** «Вперёд» на запись уже закрытого окна — вернуться */
  | 'bounce'
  /** Закрыть верхнее окно */
  | 'close'
  /** Уход со страницы с несохранённым вводом — спросить */
  | 'ask';

export function popAction({ from, to, ownBack, overlayOpen, pageDirty }: {
  from: unknown; to: unknown; ownBack: boolean; overlayOpen: boolean; pageDirty: boolean;
}): PopAction {
  if (ownBack) return 'settle';
  const same = indexOf(from) === indexOf(to);
  if (isMarked(from)) {
    // Ушли дальше, чем на одну запись (список истории по долгому нажатию)
    if (!same) return 'route';
    return overlayOpen ? 'close' : 'settle';
  }
  if (isMarked(to)) return same ? 'bounce' : 'route';
  const back = (indexOf(to) ?? -1) < (indexOf(from) ?? 0);
  return pageDirty && back ? 'ask' : 'route';
}

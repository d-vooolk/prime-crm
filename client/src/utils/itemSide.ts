/** Сторона у услуги «по сторонам» (Service.bySides): фары и т.п. Стандартная цена — за сторону */
export type ItemSide = 'LEFT' | 'RIGHT' | 'PAIR';
/** Сторона в разделении пары между сотрудниками */
export type SplitSide = Exclude<ItemSide, 'PAIR'>;

/** Переключатель в записи: Лево / Право / Пара */
export const SIDE_OPTIONS: { value: ItemSide; label: string }[] = [
  { value: 'LEFT', label: 'Лево' },
  { value: 'RIGHT', label: 'Право' },
  { value: 'PAIR', label: 'Пара' },
];

/** Как сторона пишется в документах: «Название — левая сторона» */
export const SIDE_DOC_LABEL: Record<ItemSide, string> = {
  LEFT: 'левая сторона',
  RIGHT: 'правая сторона',
  PAIR: 'обе стороны',
};

/** Коротко — у сотрудника в разделении пары */
export const SPLIT_SIDE_SHORT: Record<SplitSide, string> = { LEFT: 'Л', RIGHT: 'П' };
export const SPLIT_SIDE_LABEL: Record<SplitSide, string> = { LEFT: 'Левая', RIGHT: 'Правая' };

/** Название позиции со стороной: «Замена стекла фары — левая сторона» */
export function nameWithSide(name: string, side?: ItemSide | null): string {
  return side ? `${name} — ${SIDE_DOC_LABEL[side]}` : name;
}

/** Пара — это две стороны: выбор стороны задаёт количество */
export function quantityForSide(side: ItemSide, quantity: number): number {
  if (side === 'PAIR') return Math.max(quantity, 2);
  return quantity >= 2 ? 1 : quantity;
}

/** Количество задаёт сторону: 2 и больше — пара, вернули на 1 с пары — лево */
export function sideForQuantity(quantity: number, side: ItemSide | null | undefined): ItemSide {
  if (quantity >= 2) return 'PAIR';
  return side && side !== 'PAIR' ? side : 'LEFT';
}

/**
 * Услуга с «Парой» по умолчанию (Bi-Led на обе фары) — цена за пару: количество 1,
 * одна сторона — цена 0 (вводят вручную). Остальные — цена за сторону, пара — количество 2
 */
export const isPairPriced = (defaultSide: ItemSide | null | undefined) => defaultSide === 'PAIR';

/**
 * Позиция услуги «по сторонам» при добавлении в запись: сторона по умолчанию из настроек услуги.
 * Цена за сторону: если количество уже задано (бот согласовал 2 шт.) — оно главнее
 */
export function initialSide(defaultSide: ItemSide | null | undefined, quantity?: number): { side: ItemSide; quantity: number } {
  const side = defaultSide ?? 'LEFT';
  if (isPairPriced(side)) return { side, quantity: quantity ?? 1 };
  if (quantity === undefined) return { side, quantity: 1 };
  return { side: sideForQuantity(quantity, side), quantity };
}

interface SplitEntryLike { name: string; amount: number; side?: SplitSide }

/** Разделение пары по сторонам: у сотрудников проставлены стороны */
export const isSplitBySides = (entries: SplitEntryLike[] | null | undefined) => !!entries?.some(e => e.side);

/**
 * Включили «Разделить по сторонам»: два сотрудника (первые выбранные), левая и правая
 * сторона, чистая прибыль поровну. Суммы потом можно поправить
 */
export function splitBySides<T extends SplitEntryLike>(entries: T[], netProfit: number): SplitEntryLike[] {
  const left = Math.round((netProfit / 2) * 100) / 100;
  const right = Math.round((netProfit - left) * 100) / 100;
  return [
    { name: entries[0]?.name ?? '', amount: left, side: 'LEFT' },
    { name: entries[1]?.name ?? '', amount: right, side: 'RIGHT' },
  ];
}

/** Выключили «Разделить по сторонам» — обычное разделение с теми же суммами */
export const withoutSides = <T extends SplitEntryLike>(entries: T[]): SplitEntryLike[] =>
  entries.map(({ name, amount }) => ({ name, amount }));

/** Подпись сотрудника в разделении: «Иванов (Л)» */
export const splitEntryName = (e: SplitEntryLike) => (e.side ? `${e.name} (${SPLIT_SIDE_SHORT[e.side]})` : e.name);

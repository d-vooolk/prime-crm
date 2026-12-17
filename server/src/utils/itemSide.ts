/** Сторона у услуги «по сторонам» (Service.bySides) — как в client/src/utils/itemSide.ts */
export type ItemSide = 'LEFT' | 'RIGHT' | 'PAIR';

const SIDE_LABEL: Record<ItemSide, string> = {
  LEFT: 'левая сторона',
  RIGHT: 'правая сторона',
  PAIR: 'обе стороны',
};

/** «Замена стекла фары — левая сторона» */
export function nameWithSide(name: string, side?: ItemSide | null): string {
  return side ? `${name} — ${SIDE_LABEL[side]}` : name;
}

/**
 * Название работы для сотрудника в расчёте ЗП: пару разделили по сторонам и он делал
 * одну — его сторона, иначе сторона позиции
 */
export function sideForServiceman(
  item: { side?: ItemSide | null; servicemanSplit: unknown },
  name: string,
): ItemSide | null {
  const split = Array.isArray(item.servicemanSplit) ? (item.servicemanSplit as { name: string; side?: ItemSide }[]) : [];
  const sides = new Set(split.filter(e => e.name === name && e.side).map(e => e.side!));
  if (sides.size === 1) return [...sides][0];
  return item.side ?? null;
}

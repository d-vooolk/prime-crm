import { Prisma } from '@prisma/client';
import type { DbClient } from '../prisma/client';
import { roundMoney } from './currency.service';
import { dealServicemen, fitSplit, freezePercents } from './accounting/salaryCalc';

/** Позиция до правки закрытой сделки: что в ней уже запомнено */
export interface PreviousItem {
  serviceId: string;
  equipmentId: string | null;
  equipmentCost: number | null;
  netProfit: number | null;
  servicemanName: string | null;
  servicemanSplit: unknown;
  salaryPercents: unknown;
}

/** Прежняя позиция для новой: та же услуга, лучше — с тем же сотрудником и модулем. Найденная изымается */
export function takePrevious(
  rest: PreviousItem[],
  item: Pick<PreviousItem, 'serviceId' | 'servicemanName' | 'equipmentId'>,
): PreviousItem | undefined {
  let best = -1;
  let bestScore = -1;
  rest.forEach((p, i) => {
    if (p.serviceId !== item.serviceId) return;
    const score = (p.servicemanName === item.servicemanName ? 2 : 0) + (p.equipmentId === item.equipmentId ? 1 : 0);
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best === -1 ? undefined : rest.splice(best, 1)[0];
}

/**
 * Итоги позиций закрытой сделки: прибыль, доли сотрудников, проценты ЗП, цена модуля и список модулей
 * сделки (карточка, акт, договор). previous — позиции до правки: запомненные в них проценты и цена
 * модуля сохраняются, чтобы пересохранение старой сделки не меняло прошлую зарплату
 */
export async function settleDealItems(db: DbClient, recordId: string, previous: PreviousItem[] = []) {
  const items = await db.recordItem.findMany({
    where: { recordId },
    include: { service: { include: { category: true } }, equipment: true },
  });
  const names = dealServicemen(items);
  const staff = names.length
    ? await db.serviceman.findMany({ where: { name: { in: names } }, select: { name: true, profitPercent: true } })
    : [];
  const profitPercents = new Map(staff.map(s => [s.name, s.profitPercent]));
  const rest = [...previous];

  for (const item of items) {
    if (item.service.isProduct) {
      // Товары в зарплату не идут
      await db.recordItem.update({
        where: { id: item.id },
        data: { netProfit: 0, servicemanName: null, salaryPercents: Prisma.DbNull, equipmentCost: null },
      });
      continue;
    }
    const prev = takePrevious(rest, item);
    const hasModule = item.service.hasEquipment && !!item.equipment;
    const savedCost = prev?.equipmentId === item.equipmentId ? prev?.equipmentCost : null;
    const equipmentCost = hasModule ? savedCost ?? item.equipment!.retailPrice ?? 0 : null;
    const netProfit = roundMoney(item.price * item.quantity - (equipmentCost ?? 0));
    const split = fitSplit(item.servicemanSplit, netProfit, prev);
    await db.recordItem.update({
      where: { id: item.id },
      data: {
        netProfit,
        equipmentCost,
        salaryPercents: freezePercents(item, profitPercents, prev?.salaryPercents) as unknown as Prisma.InputJsonValue,
        ...(split && { servicemanSplit: split as unknown as Prisma.InputJsonValue }),
      },
    });
  }

  const deal = await db.deal.findUniqueOrThrow({ where: { recordId }, select: { id: true } });
  await db.dealEquipment.deleteMany({ where: { dealId: deal.id } });
  const equipmentIds = items.flatMap(i => (i.equipmentId ? [i.equipmentId] : []));
  if (equipmentIds.length) {
    await db.dealEquipment.createMany({ data: equipmentIds.map(equipmentId => ({ dealId: deal.id, equipmentId })) });
  }
}

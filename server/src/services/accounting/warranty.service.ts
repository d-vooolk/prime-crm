import { prisma } from '../../prisma/client';
import { getPeriodRange } from '../analytics.service';
import { dashboardEmployees } from './employeesBoard.service';
import {
  warrantyMonths, WarrantyPeriod, warrantyRange, warrantyRating, warrantyServicemen, WarrantyVisit,
} from './warranty.logic';

/** Закрытые записи с гарантийной услугой за всё время (их единицы в месяц). Перенесённые из старой программы — не статистика */
async function loadVisits(): Promise<WarrantyVisit[]> {
  const records = await prisma.record.findMany({
    where: {
      status: 'CLOSED',
      importKey: null,
      deal: { isNot: null },
      items: { some: { service: { isWarranty: true } } },
    },
    select: {
      serviceman: true,
      deal: { select: { closedAt: true } },
      items: {
        where: { service: { isWarranty: true } },
        select: {
          warrantyServiceman: true, servicemanName: true, servicemanSplit: true, netProfit: true,
          service: { select: { customPercent: true } },
        },
      },
    },
  });
  return records.flatMap(r => (r.deal
    ? [{ closedAt: r.deal.closedAt, servicemen: warrantyServicemen(r.items, r.serviceman) }]
    : []));
}

export const warrantyService = {
  /** Плитка дашборда: возвраты за период плиток и ряд по месяцам */
  async summary(period: Parameters<typeof getPeriodRange>[0]) {
    const visits = await loadVisits();
    const { from, to } = getPeriodRange(period);
    return {
      count: visits.filter(v => v.closedAt >= from && v.closedAt <= to).length,
      months: warrantyMonths(visits, new Date()),
    };
  },

  /** Антирейтинг «Сотрудников»: тройка, к кому чаще возвращались по гарантии */
  async antiLeaders(period: WarrantyPeriod) {
    const { from, to } = warrantyRange(period, new Date());
    const [visits, employees] = await Promise.all([loadVisits(), dashboardEmployees()]);
    return warrantyRating(visits.filter(v => v.closedAt >= from && v.closedAt < to), employees.map(e => e.name))
      .slice(0, 3)
      .map((r, i) => ({ ...r, place: i + 1 }));
  },

  /** Гарантии сотрудника по месяцам за всё время */
  async ofServiceman(name: string) {
    const visits = (await loadVisits()).filter(v => v.servicemen.includes(name));
    return { total: visits.length, months: warrantyMonths(visits, new Date()) };
  },
};

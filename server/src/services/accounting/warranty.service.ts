import { prisma } from '../../prisma/client';
import { dashboardEmployees } from './employeesBoard.service';
import {
  warrantyBreakdown, warrantyMonths, WarrantyPeriod, warrantyRange, warrantyRating, warrantyServicemen, WarrantyVisit,
} from './warranty.logic';

/**
 * Гарантии за всё время (их единицы в месяц). Администраторы отмечают их то услугой, то источником
 * «Гарантия» — считаются оба, запись с обоими признаками — один раз. Отменённые и перенесённые
 * из старой программы не считаются
 */
async function loadVisits(): Promise<WarrantyVisit[]> {
  const records = await prisma.record.findMany({
    where: {
      status: { not: 'CANCELLED' },
      importKey: null,
      OR: [
        { items: { some: { service: { isWarranty: true } } } },
        { clientSource: { name: { contains: 'гарант', mode: 'insensitive' } } },
      ],
    },
    select: {
      status: true,
      scheduledAt: true,
      serviceman: true,
      deal: { select: { closedAt: true } },
      items: {
        select: {
          warrantyServiceman: true, servicemanName: true, servicemanSplit: true, netProfit: true,
          service: { select: { customPercent: true, isWarranty: true } },
        },
      },
    },
  });
  return records.map((r) => {
    const warrantyItems = r.items.filter(i => i.service.isWarranty);
    return {
      date: r.deal?.closedAt ?? r.scheduledAt,
      closed: r.status === 'CLOSED',
      // Гарантия только по источнику — без гарантийной услуги исполнители берутся из всех работ
      servicemen: warrantyServicemen(warrantyItems.length ? warrantyItems : r.items, r.serviceman),
    };
  });
}

export const warrantyService = {
  /** Плитка дашборда: гарантии за календарный период и ряд по месяцам */
  async summary(period: WarrantyPeriod) {
    const visits = await loadVisits();
    const now = new Date();
    const { from, to } = warrantyRange(period, now);
    return { ...warrantyBreakdown(visits, from, to), months: warrantyMonths(visits, now) };
  },

  /** Гарантии за произвольный период [from; to) — вкладка «Каналы привлечения» */
  async breakdown(from: Date, to: Date) {
    return warrantyBreakdown(await loadVisits(), from, to);
  },

  /** Антирейтинг «Сотрудников»: тройка, к кому чаще возвращались по гарантии */
  async antiLeaders(period: WarrantyPeriod) {
    const { from, to } = warrantyRange(period, new Date());
    const [visits, employees] = await Promise.all([loadVisits(), dashboardEmployees()]);
    return warrantyRating(visits.filter(v => v.date >= from && v.date < to), employees.map(e => e.name))
      .slice(0, 3)
      .map((r, i) => ({ ...r, place: i + 1 }));
  },

  /** Гарантии сотрудника по месяцам за всё время */
  async ofServiceman(name: string) {
    const visits = (await loadVisits()).filter(v => v.servicemen.includes(name));
    return { total: visits.length, months: warrantyMonths(visits, new Date()) };
  },
};

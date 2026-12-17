import { effectiveSalaryMonth, SalaryMonth } from '../salaryRates';

/**
 * Чистые расчёты зарплаты — без базы, чтобы их можно было проверить тестами.
 * Расчётный период месяца M: с 25-го числа месяца M−1 по 24-е число месяца M.
 */

export interface SplitEntry { name: string; amount: number; side?: 'LEFT' | 'RIGHT' }

/** Границы расчётного периода: [from; to) */
export function salaryPeriod(year: number, month: number) {
  return {
    from: new Date(year, month - 2, 25),
    to: new Date(year, month - 1, 25),
  };
}

/**
 * Доля сотрудника в позиции записи (сумма, с которой считается процент).
 * Работа поделена между мастерами — его часть из дележа; иначе вся прибыль позиции,
 * если исполнитель — он. null — сотрудник эту позицию не делал.
 */
export function servicemanShare(
  item: { servicemanName: string | null; servicemanSplit: unknown; netProfit: number | null },
  name: string,
): number | null {
  if (!item.servicemanSplit) {
    return item.servicemanName === name ? (item.netProfit ?? 0) : null;
  }
  const split = item.servicemanSplit as SplitEntry[];
  // Один сотрудник может стоять в дележе дважды (обе стороны пары) — доли складываются
  const entries = Array.isArray(split) ? split.filter(s => s.name === name) : [];
  return entries.length ? entries.reduce((sum, s) => sum + (Number(s.amount) || 0), 0) : null;
}

/** Процент сотрудника: свой у услуги, иначе у категории, иначе личный процент сотрудника */
export function effectivePercent(
  service: { customPercent: number | null; category?: { customPercent: number | null } | null },
  profitPercent: number,
): number {
  return service.customPercent ?? service.category?.customPercent ?? profitPercent;
}

/** Расчётный месяц, в который работы сотрудника в сделке попадают в ЗП: его перенос или месяц закрытия */
export function salaryMonthFor(
  deal: { closedAt: Date; salaryTransfers: (SalaryMonth & { servicemanName: string })[] },
  servicemanName: string,
): SalaryMonth {
  const transfer = deal.salaryTransfers.find(t => t.servicemanName === servicemanName);
  return transfer ? { year: transfer.year, month: transfer.month } : effectiveSalaryMonth(deal.closedAt);
}

/** Выплата с доли по проценту, с округлением до копейки */
export const paymentFor = (share: number, percent: number) => Math.round(share * percent) / 100;

type DealItem = Parameters<typeof servicemanShare>[0] & {
  service: Parameters<typeof effectivePercent>[0];
};

/** Все сотрудники, которые делали позиции сделки: исполнители и участники дележа */
export function dealServicemen(items: DealItem[]): string[] {
  const names = new Set<string>();
  for (const item of items) {
    if (item.servicemanSplit && Array.isArray(item.servicemanSplit)) {
      (item.servicemanSplit as SplitEntry[]).forEach(s => names.add(s.name));
    } else if (item.servicemanName) {
      names.add(item.servicemanName);
    }
  }
  return [...names];
}

/**
 * Заработок каждого сотрудника с одной сделки — по тем же правилам, что и зарплата за месяц.
 * profitPercents — личные проценты сотрудников (кого нет — 0).
 */
export function dealPayments(items: DealItem[], profitPercents: Map<string, number>): Map<string, number> {
  const result = new Map<string, number>();
  for (const name of dealServicemen(items)) {
    let total = 0;
    for (const item of items) {
      const share = servicemanShare(item, name);
      if (share !== null) total += paymentFor(share, effectivePercent(item.service, profitPercents.get(name) ?? 0));
    }
    result.set(name, Math.round(total * 100) / 100);
  }
  return result;
}

/** Итог за месяц: процент с работ + оклад + премии − штрафы */
export function adjustedTotal(
  workPayment: number,
  baseSalary: number,
  adjustments: Array<{ type: 'FINE' | 'BONUS'; amount: number }>,
): number {
  const bonus = adjustments.filter(a => a.type === 'BONUS').reduce((s, a) => s + a.amount, 0);
  const fine = adjustments.filter(a => a.type === 'FINE').reduce((s, a) => s + a.amount, 0);
  return workPayment + baseSalary + bonus - fine;
}

/**
 * Зарплатный фонд по расчётам сотрудников за период: начислено, уже выдано (авансы и расчёты)
 * и сколько ещё выдать. Переплата одному (аванс больше начисленного) не уменьшает долг другим
 */
export function salaryFundTotals(list: { adjustedTotal: number; paidTotal: number }[]) {
  const cents = (v: number) => Math.round(v * 100);
  let accrued = 0;
  let paid = 0;
  let remaining = 0;
  for (const s of list) {
    const total = Math.max(0, cents(s.adjustedTotal));
    accrued += total;
    paid += cents(s.paidTotal);
    remaining += Math.max(0, total - cents(s.paidTotal));
  }
  return { accrued: accrued / 100, paid: paid / 100, remaining: remaining / 100 };
}

/** Выплата целиком закрывает остаток — расчёт, иначе аванс */
export const paymentType = (amount: number, remaining: number): 'ADVANCE' | 'FINAL' =>
  amount >= remaining ? 'FINAL' : 'ADVANCE';

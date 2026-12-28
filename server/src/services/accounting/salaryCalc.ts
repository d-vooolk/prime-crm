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

export interface SalaryPercent { name: string; percent: number }

const percentsOf = (value: unknown): SalaryPercent[] => (Array.isArray(value) ? value as SalaryPercent[] : []);

/** Процент сотрудника за позицию: запомненный при закрытии сделки, иначе действующий сейчас */
export function itemPercent(
  item: { salaryPercents?: unknown; service: Parameters<typeof effectivePercent>[0] },
  name: string,
  profitPercent: number,
): number {
  return percentsOf(item.salaryPercents).find(p => p.name === name)?.percent
    ?? effectivePercent(item.service, profitPercent);
}

/**
 * Проценты, которые запоминаются в позиции закрытой сделки. saved — уже запомненные (сделку правят):
 * у прежних сотрудников процент остаётся, у добавленных — действующий сейчас
 */
export function freezePercents(item: DealItem, profitPercents: Map<string, number>, saved?: unknown): SalaryPercent[] {
  return dealServicemen([item]).map(name => ({
    name,
    percent: itemPercent({ salaryPercents: saved, service: item.service }, name, profitPercents.get(name) ?? 0),
  }));
}

const cents = (v: number) => Math.round(v * 100);
const splitTotal = (split: SplitEntry[]) => split.reduce((s, e) => s + cents(Number(e.amount) || 0), 0);
const sameSplit = (a: SplitEntry[], b: SplitEntry[]) => a.length === b.length
  && a.every((e, i) => e.name === b[i].name && cents(Number(e.amount)) === cents(Number(b[i].amount)));

/**
 * Доли сотрудников под новую прибыль позиции. Прибыль изменилась, а доли не трогали — меняются
 * пропорционально; больше прибыли сумма долей не бывает. null — менять нечего
 */
export function fitSplit(
  value: unknown,
  netProfit: number,
  prev?: { servicemanSplit: unknown; netProfit: number | null },
): SplitEntry[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const split = value as SplitEntry[];
  const total = splitTotal(split);
  if (total <= 0) return null;
  const net = Math.max(0, cents(netProfit));
  const prevNet = cents(prev?.netProfit ?? 0);
  const untouched = prevNet > 0 && prevNet !== net
    && Array.isArray(prev?.servicemanSplit) && sameSplit(prev.servicemanSplit as SplitEntry[], split);
  const target = Math.min(net, untouched ? Math.round((total * net) / prevNet) : total);
  if (target === total) return null;
  let left = target;
  return split.map((e, i) => {
    const part = i === split.length - 1 ? left : Math.min(left, Math.round((cents(Number(e.amount) || 0) * target) / total));
    left -= part;
    return { ...e, amount: part / 100 };
  });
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
  salaryPercents?: unknown;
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
      if (share !== null) total += paymentFor(share, itemPercent(item, name, profitPercents.get(name) ?? 0));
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

/**
 * Строки зарплатного фонда по сотрудникам: из чего сложилось начисленное, сколько выдано и осталось.
 * Правила те же, что в salaryFundTotals, — суммы строк равны итогам. Без движений за период — не показываем
 */
export function salaryFundRows(list: {
  servicemanName: string;
  totalPayment: number;
  baseSalary: number;
  adjustments: Array<{ type: 'FINE' | 'BONUS'; amount: number }>;
  adjustedTotal: number;
  paidTotal: number;
}[]) {
  const sum = (s: (typeof list)[number], type: 'FINE' | 'BONUS') =>
    Math.round(s.adjustments.filter(a => a.type === type).reduce((t, a) => t + a.amount, 0) * 100) / 100;
  return list
    .map(s => ({
      name: s.servicemanName,
      work: Math.round(s.totalPayment * 100) / 100,
      baseSalary: s.baseSalary,
      bonus: sum(s, 'BONUS'),
      fine: sum(s, 'FINE'),
      ...salaryFundTotals([s]),
    }))
    .filter(r => r.work || r.baseSalary || r.bonus || r.fine || r.paid)
    .sort((a, b) => b.remaining - a.remaining || b.accrued - a.accrued || a.name.localeCompare(b.name, 'ru'));
}

/** Выплата целиком закрывает остаток — расчёт, иначе аванс */
export const paymentType = (amount: number, remaining: number): 'ADVANCE' | 'FINAL' =>
  amount >= remaining ? 'FINAL' : 'ADVANCE';

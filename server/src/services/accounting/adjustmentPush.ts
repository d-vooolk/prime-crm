import { MONTH_NAMES_SHORT } from './shared';

/** Текст пуша сотруднику о назначенном штрафе или премии */
export function adjustmentPushPayload(adj: {
  id: string; type: 'FINE' | 'BONUS'; amount: number; reason: string; year: number; month: number;
}) {
  const amount = adj.amount.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  return {
    title: adj.type === 'BONUS' ? `Премия ${amount} р.` : `Штраф ${amount} р.`,
    body: `${adj.reason}\nЗП за ${MONTH_NAMES_SHORT[adj.month - 1]} ${adj.year}`.slice(0, 200),
    url: '/accounting?tab=salary',
    tag: `salary-adjustment-${adj.id}`,
  };
}

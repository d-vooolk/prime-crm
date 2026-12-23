import type { Record } from '@/types';

/**
 * Сколько по записи ещё не получено. У закрытой — итог сделки (предоплата уже проведена
 * через кассу, повторно не вычитаем), у остальных — сумма позиций минус внесённая предоплата.
 */
export function recordUnpaid(r: Pick<Record, 'deal' | 'items'>): number {
  if (r.deal) return r.deal.finalPrice;
  const total = r.items.reduce((s, i) => s + i.price * i.quantity, 0);
  const prepaid = r.items.reduce((s, i) => s + (i.prepaidAmount || 0), 0);
  return Math.max(0, total - prepaid);
}

/** Что показываем как статус: «Готов к выдаче» — отметка у активной записи (readyAt), а не отдельный статус в базе */
export type RecordStage = Record['status'] | 'READY';

export const STAGE_LABELS: globalThis.Record<RecordStage, string> = {
  ACTIVE: 'Активна',
  READY: 'Готов к выдаче',
  CLOSED: 'Завершена',
  CANCELLED: 'Отменена',
};

export function recordStage(r: Pick<Record, 'status' | 'readyAt'>): RecordStage {
  return r.status === 'ACTIVE' && r.readyAt ? 'READY' : r.status;
}

const DAY_ORDER: globalThis.Record<Record['status'], number> = { ACTIVE: 0, CLOSED: 1, CANCELLED: 2 };

/** Столбец дня в расписании: активные, под ними закрытые, в самом низу отменённые; внутри — по времени записи */
export function sortDayRecords<T extends Pick<Record, 'status' | 'scheduledAt'>>(records: T[]): T[] {
  return [...records].sort((a, b) =>
    DAY_ORDER[a.status] - DAY_ORDER[b.status]
    || new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
}

/** Сумма столбца расписания: остаток к оплате по активным записям, кроме тех, у кого включено «Скрыть сумму» */
export function openSum(records: Pick<Record, 'status' | 'sumHidden' | 'deal' | 'items'>[]): number {
  return records
    .filter(r => r.status === 'ACTIVE' && !r.sumHidden)
    .reduce((s, r) => s + recordUnpaid(r), 0);
}

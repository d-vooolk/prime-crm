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

const STAGE_ORDER: globalThis.Record<RecordStage, number> = { ACTIVE: 0, READY: 1, CLOSED: 2, CANCELLED: 3 };

/** Столбец дня в расписании: активные, готовые к выдаче, закрытые, в самом низу отменённые; внутри — по времени записи */
export function sortDayRecords<T extends Pick<Record, 'status' | 'scheduledAt' | 'readyAt'>>(records: T[]): T[] {
  return [...records].sort((a, b) =>
    STAGE_ORDER[recordStage(a)] - STAGE_ORDER[recordStage(b)]
    || new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
}

/** Столбец «Незавершённые»: готовые к выдаче — под активными, внутри — порядок сервера (новые сверху) */
export function sortIncomplete<T extends Pick<Record, 'status' | 'readyAt'>>(records: T[]): T[] {
  return [...records].sort((a, b) => STAGE_ORDER[recordStage(a)] - STAGE_ORDER[recordStage(b)]);
}

/** Сумма столбца расписания: остаток к оплате по активным записям, кроме тех, у кого включено «Скрыть сумму» */
export function openSum(records: Pick<Record, 'status' | 'sumHidden' | 'deal' | 'items'>[]): number {
  return records
    .filter(r => r.status === 'ACTIVE' && !r.sumHidden)
    .reduce((s, r) => s + recordUnpaid(r), 0);
}

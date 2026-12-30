import type { ClientWithRecords, Record as CrmRecord, RecordItem } from '@/types';
import type { RecordFormData, SelectedService } from './types';
import { withMainServiceman } from './calc';

/** Запись по гарантии: гарантийная услуга или источник клиента «Гарантия» — как в отчётах (warranty.service.ts) */
export const isWarrantyVisit = (services: SelectedService[], sourceName?: string) =>
  services.some(s => s.isWarranty && !s.isProduct) || !!sourceName?.toLowerCase().includes('гарант');

const performerOf = (item: RecordItem) => item.servicemanName || item.servicemanSplit?.[0]?.name || null;

/** Кто делал авто в этом визите. Гарантию мог сделать другой — тогда тот, чья она */
function visitOwner(record: Pick<CrmRecord, 'serviceman' | 'items'>): string | null {
  const works = record.items.filter(i => !i.service.isProduct);
  return works.find(i => i.service.isWarranty && i.warrantyServiceman)?.warrantyServiceman
    || record.serviceman
    || works.map(performerOf).find(Boolean)
    || null;
}

/** Кто делал эту машину в последней завершённой записи клиента; визиты без сотрудника пропускаются */
export function lastCarServiceman(records: ClientWithRecords['records'], carId: string): string | null {
  return records
    .filter(r => r.carId === carId && r.status === 'CLOSED')
    .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime())
    .map(visitOwner)
    .find(Boolean) ?? null;
}

export interface WarrantyOwner {
  name: string;
  /** Работает и делает работы; уволенному гарантия засчитывается, но сотрудником записи он не ставится */
  available: boolean;
}

/**
 * Подставить того, кто делал авто: основным сотрудником записи и в «Чья гарантия». Выбранное вручную
 * не меняется, подставленное раньше (prev) — заменяется или убирается: выбрали другую машину, гарантии уже нет
 */
export function withWarrantyOwner(data: RecordFormData, prev: string | null, owner: WarrantyOwner | null): RecordFormData {
  const auto = (value: string | null | undefined) => value === undefined || (!!prev && value === prev);
  const main = !data.serviceman || data.serviceman === prev ? (owner?.available ? owner.name : '') : data.serviceman;
  return {
    ...data,
    serviceman: main,
    services: withMainServiceman(data.services, data.serviceman, main).map(s => (
      s.isWarranty && !s.isProduct && auto(s.warrantyServiceman) ? { ...s, warrantyServiceman: owner?.name } : s
    )),
  };
}

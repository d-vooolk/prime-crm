import { clientsApi } from '@/api/clients.api';
import { recordsApi, RecordOrigin } from '@/api/records.api';
import type { Record as CrmRecord } from '@/types';
import type { RecordFormData } from './types';
import { buildRecordPayload } from './recordForm';

/** Клиент записи: выбранный, найденный по номеру или новый */
async function resolveClientId(data: RecordFormData): Promise<string> {
  if (data.clientId) return data.clientId;
  const digits = data.clientPhone.replace(/\D/g, '');
  const existing = await clientsApi.searchByPhone(data.clientPhone);
  const same = existing.find(c => c.phone.replace(/\D/g, '') === digits);
  if (same) return same.id;
  return (await clientsApi.create({ name: data.clientName, phone: data.clientPhone })).id;
}

interface Options {
  /** Уже сохранённая запись — её обновляем; не задано — создаём новую */
  record?: CrmRecord;
  origin?: RecordOrigin;
  notifyReschedule: boolean;
}

export async function saveRecord(data: RecordFormData, { record, origin, notifyReschedule }: Options): Promise<CrmRecord> {
  if (record) {
    await clientsApi.update(record.clientId, { name: data.clientName, phone: data.clientPhone });
    return recordsApi.update(record.id, { ...buildRecordPayload(data, record.clientId), notifyReschedule });
  }
  return recordsApi.create({ ...buildRecordPayload(data, await resolveClientId(data)), ...origin });
}

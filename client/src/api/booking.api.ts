import type { ItemSide } from '@/utils/itemSide';
import http from './http';

export type BookingProposalStatus = 'PENDING' | 'RECORDED' | 'REJECTED';

export interface BookingProposalService {
  id: string;
  name: string;
  categoryName: string;
  standardPrice: number;
  estimatedTime: number;
  isProduct: boolean;
  hasEquipment: boolean;
  bySides?: boolean;
  defaultSide?: ItemSide;
}

/** Строка работ с ценой, согласованной с клиентом в переписке */
export interface BookingProposalLine extends BookingProposalService {
  price: number;
  quantity: number;
}

/** Машина из справочника авто (марка — id марки, модель и поколение — их id в справочнике) */
export interface BookingProposalCar {
  brandId: string;
  brand: string;
  modelId: string;
  model: string;
  generationId: string | null;
  generationName: string | null;
  year: string | null;
}

/** Предложение записи от ИИ-бота: клиенту уже сказали день и время */
export interface BookingProposal {
  id: string;
  /** Откуда клиент: instagram */
  channel: string;
  clientName: string;
  phone: string | null;
  /** Машина словами клиента */
  car: string | null;
  scheduledAt: string;
  services: BookingProposalService[];
  /** Работы и товары с согласованными ценами — так они встают в запись */
  lines: BookingProposalLine[];
  /** Машина из справочника, если бот её нашёл */
  carInfo: BookingProposalCar | null;
  /** Источник клиента по каналу (instagram → «Instagram») */
  clientSourceId: string | null;
  /** Ориентировочная сумма работ — ей предложение занимает день */
  amount: number;
  summary: string | null;
  status: BookingProposalStatus;
  rejectReason: string | null;
  handledAt: string | null;
  handledByName: string | null;
  recordId: string | null;
  createdAt: string;
}

/** Загрузка дня: сумма работ записей и ждущих предложений против лимита */
export interface DayLoad {
  date: string;
  load: number;
  limit: number;
  free: number;
}

export interface BookingSettings {
  dailyLimit: number;
}

export const bookingApi = {
  list: (status: 'pending' | 'handled') =>
    http.get<{ data: BookingProposal[] }>('/booking/proposals', { params: { status } }).then(r => r.data.data),

  pendingCount: () =>
    http.get<{ data: { count: number } }>('/booking/proposals/count').then(r => r.data.data.count),

  reject: (id: string, reason?: string) =>
    http.post<{ data: BookingProposal }>(`/booking/proposals/${id}/reject`, { reason }).then(r => r.data.data),

  /** Привязать запись, созданную из окна с данными предложения */
  attachRecord: (id: string, recordId: string) =>
    http.post<{ data: BookingProposal }>(`/booking/proposals/${id}/record`, { recordId }).then(r => r.data.data),

  dayLoads: (days: number) =>
    http.get<{ data: DayLoad[] }>('/booking/load', { params: { days } }).then(r => r.data.data),

  getSettings: () =>
    http.get<{ data: BookingSettings }>('/booking/settings').then(r => r.data.data),

  updateSettings: (data: BookingSettings) =>
    http.put<{ data: BookingSettings }>('/booking/settings', data).then(r => r.data.data),
};

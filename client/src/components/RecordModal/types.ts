import { ForeignCurrency, ServicemanSplitEntry } from '@/types';
import { ServicemanOption } from '@/components/ServicemanBadge';
import type { ItemSide } from '@/utils/itemSide';

export interface SelectedService {
  serviceId: string;
  serviceName: string;
  categoryName: string;
  price: number;
  quantity: number;
  estimatedTime: number;
  hasEquipment?: boolean;
  equipmentId?: string;
  prepaidAmount?: number;
  prepaidByCard?: boolean;
  /** Предоплата в валюте: prepaidAmount — её эквивалент в BYN */
  prepaidCurrency?: ForeignCurrency | null;
  prepaidCurrencyAmount?: number | null;
  prepaidRate?: number | null;
  isProduct?: boolean;
  /** Услуга «по сторонам» — у позиции переключатель Лево / Право / Пара */
  bySides?: boolean;
  /** Сторона (только у услуги «по сторонам»); пара — количество 2 */
  side?: ItemSide | null;
  /** Сторона по умолчанию из услуги: «Пара» — цена за пару (одна сторона — цена 0) */
  defaultSide?: ItemSide;
  /** Стандартная цена услуги — возвращается, когда цену за пару снова переключили на «Пару» */
  standardPrice?: number;
  /**
   * Кто выполнял услугу.
   * undefined — не задано, подставляется основной мастер записи (шаг 1);
   * null — назначение снято; строка — выбран конкретный сотрудник.
   */
  servicemanName?: string | null;
  /** Гарантийная работа — под сотрудником выбирают, чья это гарантия */
  isWarranty?: boolean;
  /** Чья гарантия; пусто — основного сотрудника записи */
  warrantyServiceman?: string | null;
  /** Работа разделена между сотрудниками; при этом servicemanName не используется */
  servicemanSplit?: ServicemanSplitEntry[] | null;
}

export interface RecordFormData {
  // Клиент
  clientId?: string;
  clientName: string;
  clientPhone: string;
  /** Примечание к этой записи (Record.notes) */
  clientNotes?: string;
  /** Заметка из карточки выбранного клиента — только показывается */
  clientCardNotes?: string;
  // Авто
  carId?: string;
  carBrandId: string;
  carBrand: string;
  carModelId: string;
  carModel: string;
  carGenerationId?: string;
  carGenerationName?: string;
  carYear: string;
  carPlateNumber?: string;
  carMileage?: string;
  // Запись
  date: string;
  time: string;
  serviceman: string;
  receptionist?: string;
  /** Откуда пришёл клиент (id из справочника); необязательно */
  clientSourceId?: string | null;
  /** Источник, уже сохранённый в записи, — подпись, даже если его скрыли из справочника */
  savedClientSource?: { id: string; name: string } | null;
  // Юр. лицо
  isLegalEntity?: boolean;
  legalCompanyName?: string;
  legalAddress?: string;
  legalActualAddress?: string;
  legalPostalAddress?: string;
  legalBankDetails?: string;
  legalBic?: string;
  legalUnp?: string;
  legalOkpo?: string;
  legalPhone?: string;
  legalEmail?: string;
  legalRepresentativePosition?: string;
  legalRepresentativePositionGenitive?: string;
  legalRepresentative?: string;
  legalRepresentativeGenitive?: string;
  legalBasis?: string;
  legalVin?: string;
  legalEndDate?: string;
  legalWarranty?: string;
  executorSignatoryName?: string;
  executorSignatoryNameGenitive?: string;
  executorSignatoryPosition?: string;
  executorSignatoryPositionGenitive?: string;
  executorSignatoryBasis?: string;
  // Услуги
  services: SelectedService[];
}

export const emptyFormData: RecordFormData = {
  clientName: '',
  clientPhone: '+375 ',
  clientNotes: '',
  carBrandId: '',
  carBrand: '',
  carModelId: '',
  carModel: '',
  carGenerationId: '',
  carGenerationName: '',
  carYear: '',
  date: '',
  time: '09:00',
  serviceman: '',
  receptionist: '',
  isLegalEntity: false,
  services: [],
};

/** Действия над позицией услуги — общие для таблицы (десктоп) и карточек (мобильный) */
export interface ServiceRowContext {
  update: (serviceId: string, patch: Partial<SelectedService>) => void;
  remove: (serviceId: string) => void;
  openPrepay: (row: SelectedService) => void;
  openSplit: (row: SelectedService) => void;
  cancelSplit: (serviceId: string) => void;
  equipmentOptions: { value: string; label: string }[];
  employeeOptions: ServicemanOption[];
  /** Основной мастер записи (шаг 1) — подставляется, пока сотрудник по услуге не выбран */
  defaultServiceman: string;
  prepaymentLocked?: boolean;
  /** Закрытая сделка: сторона не обязательна */
  sidesOptional?: boolean;
}

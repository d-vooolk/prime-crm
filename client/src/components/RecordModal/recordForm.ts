import dayjs from 'dayjs';
import type { Car, Record as CrmRecord } from '@/types';
import type { CreateRecordDto } from '@/api/records.api';
import type { RecordFormData, SelectedService } from './types';
import { isPhoneValid } from './calc';

export function recordToFormData(record: CrmRecord): RecordFormData {
  return {
    clientId: record.clientId,
    clientName: record.client.name,
    clientPhone: record.client.phone,
    clientNotes: record.notes || '',
    carId: record.carId,
    carBrandId: record.car.brandId,
    carBrand: record.car.brand,
    carModelId: record.car.modelId,
    carModel: record.car.model,
    carGenerationId: record.car.generationId || '',
    carGenerationName: record.car.generationName || '',
    carYear: record.car.year,
    carPlateNumber: record.car.plateNumber || '',
    carMileage: record.car.mileage || '',
    date: dayjs(record.scheduledAt).startOf('day').toISOString(),
    time: dayjs(record.scheduledAt).format('HH:mm'),
    serviceman: record.serviceman || '',
    receptionist: record.receptionist || '',
    clientSourceId: record.clientSourceId ?? null,
    savedClientSource: record.clientSource ?? null,
    isLegalEntity: record.isLegalEntity || false,
    legalCompanyName: record.legalCompanyName || '',
    legalAddress: record.legalAddress || '',
    legalActualAddress: record.legalActualAddress || '',
    legalPostalAddress: record.legalPostalAddress || '',
    legalBankDetails: record.legalBankDetails || '',
    legalBic: record.legalBic || '',
    legalUnp: record.legalUnp || '',
    legalOkpo: record.legalOkpo || '',
    legalPhone: record.legalPhone || '',
    legalEmail: record.legalEmail || '',
    legalRepresentativePosition: record.legalRepresentativePosition || '',
    legalRepresentativePositionGenitive: record.legalRepresentativePositionGenitive || '',
    legalRepresentative: record.legalRepresentative || '',
    legalRepresentativeGenitive: record.legalRepresentativeGenitive || '',
    legalBasis: record.legalBasis || '',
    legalVin: record.legalVin || '',
    legalEndDate: record.legalEndDate || '',
    legalWarranty: record.legalWarranty || '',
    executorSignatoryName: record.executorSignatoryName || '',
    executorSignatoryNameGenitive: record.executorSignatoryNameGenitive || '',
    executorSignatoryPosition: record.executorSignatoryPosition || '',
    executorSignatoryPositionGenitive: record.executorSignatoryPositionGenitive || '',
    executorSignatoryBasis: record.executorSignatoryBasis || '',
    services: record.items.map(item => ({
      key: item.id,
      serviceId: item.serviceId,
      serviceName: item.service.name,
      categoryName: item.service.category?.name || '',
      price: item.price,
      quantity: item.quantity,
      estimatedTime: item.service.estimatedTime,
      hasEquipment: item.service.hasEquipment ?? false,
      equipmentId: item.equipmentId ?? undefined,
      ...(item.equipmentId && item.equipmentCost != null && {
        savedEquipment: { id: item.equipmentId, cost: item.equipmentCost },
      }),
      prepaidAmount: item.prepaidAmount ?? 0,
      prepaidByCard: item.prepaidByCard ?? false,
      prepaidCurrency: item.prepaidCurrency ?? null,
      prepaidCurrencyAmount: item.prepaidCurrencyAmount ?? null,
      prepaidRate: item.prepaidRate ?? null,
      isProduct: item.service.isProduct ?? false,
      isWarranty: item.service.isWarranty ?? false,
      warrantyServiceman: item.warrantyServiceman ?? null,
      bySides: item.service.bySides ?? false,
      defaultSide: item.service.defaultSide,
      standardPrice: item.service.standardPrice,
      side: item.side ?? null,
      servicemanName: item.servicemanName ?? undefined,
      servicemanSplit: item.servicemanSplit?.length ? item.servicemanSplit : undefined,
    })),
  };
}

/**
 * Машина из старой программы, которой не нашлось в справочнике (id вида legacy-*, сервер — recordCar.logic.ts).
 * Показываем, какая была, но выбрать нельзя: без справочника нет поколения и фото
 */
export const isLegacyCar = (car: Pick<Car, 'brandId' | 'modelId'>) =>
  car.brandId.startsWith('legacy-') || car.modelId.startsWith('legacy-');

/** Поля формы из машины клиента; без машины — пустые */
export const carFields = (car?: Car): Partial<RecordFormData> => ({
  carId: car?.id,
  carBrandId: car?.brandId || '',
  carBrand: car?.brand || '',
  carModelId: car?.modelId || '',
  carModel: car?.model || '',
  carGenerationId: car?.generationId || '',
  carGenerationName: car?.generationName || '',
  carYear: car?.year || '',
  carPlateNumber: car?.plateNumber || '',
  carMileage: car?.mileage || '',
});

/**
 * Машина клиента, которую можно выбрать сразу. Авто уже указано (предложение ИИ-бота) — такая же,
 * чтобы не завести дубль; не указано — единственная. Подходящих несколько — выбирает администратор
 */
export function carToPreselect(data: RecordFormData, cars: Car[]): Car | undefined {
  if (data.carId) return undefined;
  const known = cars.filter(car => !isLegacyCar(car));
  const fit = data.carBrandId || data.carModelId
    ? known.filter(car => car.brandId === data.carBrandId && car.modelId === data.carModelId
      && (!data.carGenerationId || car.generationId === data.carGenerationId))
    : cars.length === 1 ? known : [];
  return fit.length === 1 ? fit[0] : undefined;
}

export type FormField =
  | 'clientPhone' | 'clientName' | 'carBrandId' | 'carModelId' | 'carGenerationId' | 'carYear'
  | 'date' | 'time' | 'legalWarranty' | 'services' | 'sides';

/** Незаполненные поля: подпись под полем */
export type FormErrors = Partial<Record<FormField, string>>;

export const FIELD_NAMES: Record<FormField, string> = {
  clientPhone: 'телефон', clientName: 'ФИО', carBrandId: 'марка', carModelId: 'модель', carGenerationId: 'поколение',
  carYear: 'год', date: 'дата', time: 'время', legalWarranty: 'гарантия на работу', services: 'услуги', sides: 'сторона услуги',
};

/** Чего не хватает для сохранения. sidesOptional — закрытая сделка: сторону у прошлых услуг не знают */
export function formErrors(data: RecordFormData, sidesOptional = false): FormErrors {
  const errors: FormErrors = {};
  if (!isPhoneValid(data.clientPhone)) errors.clientPhone = 'Введите номер полностью';
  if (!data.clientName.trim()) errors.clientName = 'Укажите ФИО';
  if (!data.carBrandId) errors.carBrandId = 'Выберите марку';
  if (!data.carModelId) errors.carModelId = 'Выберите модель';
  if (!data.carYear) errors.carYear = 'Выберите год';
  if (!data.date) errors.date = 'Выберите дату';
  if (!data.time) errors.time = 'Выберите время';
  if (data.isLegalEntity && !data.legalWarranty) errors.legalWarranty = 'Выберите срок';
  if (data.services.length === 0) errors.services = 'Добавьте хотя бы одну услугу';
  if (!sidesOptional && data.services.some(s => s.bySides && !s.side)) errors.sides = 'Укажите сторону';
  return errors;
}

/** Список незаполненного — для предупреждения */
export const errorNames = (errors: FormErrors) =>
  (Object.keys(errors) as FormField[]).map(key => FIELD_NAMES[key]).join(', ');

/**
 * Назначения сотрудников отправляем только если они заданы: если оба поля
 * опустить, сервер сохранит то, что было у позиции раньше, а при закрытии
 * сделки подставится основной сотрудник записи.
 */
export function servicemanAssignment(s: SelectedService): Pick<CreateRecordDto['items'][number], 'servicemanName' | 'servicemanSplit'> {
  if (s.servicemanSplit?.length) {
    return { servicemanName: null, servicemanSplit: s.servicemanSplit };
  }
  if (s.servicemanName !== undefined || s.servicemanSplit !== undefined) {
    return { servicemanName: s.servicemanName ?? null, servicemanSplit: null };
  }
  return {};
}

/** Дата (ISO начала дня) + время «HH:mm» → ISO момента записи в локальной зоне */
export function scheduledAtIso(date: string, time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  const scheduledAt = new Date(date);
  scheduledAt.setHours(hours, minutes, 0, 0);
  return scheduledAt.toISOString();
}

/** Запись переносят на другое (ещё не наступившее) время — клиенту можно отправить SMS */
export function isRescheduled(data: Pick<RecordFormData, 'date' | 'time'>, original: Pick<CrmRecord, 'status' | 'scheduledAt'>, now = new Date()): boolean {
  if (original.status !== 'ACTIVE' || !data.date || !data.time) return false;
  const next = dayjs(scheduledAtIso(data.date, data.time));
  return !next.isSame(original.scheduledAt, 'minute') && next.isAfter(now);
}

export function buildRecordPayload(data: RecordFormData, clientId: string): CreateRecordDto {
  return {
    clientId,
    car: {
      id: data.carId,
      brand: data.carBrand,
      brandId: data.carBrandId,
      model: data.carModel,
      modelId: data.carModelId,
      generation: data.carGenerationName,
      generationId: data.carGenerationId,
      generationName: data.carGenerationName,
      year: data.carYear,
      plateNumber: data.carPlateNumber,
      mileage: data.carMileage,
    },
    scheduledAt: scheduledAtIso(data.date, data.time),
    serviceman: data.serviceman,
    receptionist: data.receptionist,
    notes: data.clientNotes,
    clientSourceId: data.clientSourceId ?? null,
    isLegalEntity: data.isLegalEntity,
    legalCompanyName: data.legalCompanyName,
    legalAddress: data.legalAddress,
    legalActualAddress: data.legalActualAddress,
    legalPostalAddress: data.legalPostalAddress,
    legalBankDetails: data.legalBankDetails,
    legalBic: data.legalBic,
    legalUnp: data.legalUnp,
    legalOkpo: data.legalOkpo,
    legalPhone: data.legalPhone,
    legalEmail: data.legalEmail,
    legalRepresentativePosition: data.legalRepresentativePosition,
    legalRepresentativePositionGenitive: data.legalRepresentativePositionGenitive,
    legalRepresentative: data.legalRepresentative,
    legalRepresentativeGenitive: data.legalRepresentativeGenitive,
    legalBasis: data.legalBasis,
    legalVin: data.legalVin,
    legalEndDate: data.legalEndDate,
    legalWarranty: data.legalWarranty,
    executorSignatoryName: data.executorSignatoryName,
    executorSignatoryNameGenitive: data.executorSignatoryNameGenitive,
    executorSignatoryPosition: data.executorSignatoryPosition,
    executorSignatoryPositionGenitive: data.executorSignatoryPositionGenitive,
    executorSignatoryBasis: data.executorSignatoryBasis,
    items: data.services.map(s => ({
      serviceId: s.serviceId,
      price: s.price,
      quantity: s.quantity,
      equipmentId: s.equipmentId,
      warrantyServiceman: s.isWarranty ? s.warrantyServiceman ?? null : null,
      side: s.side ?? null,
      prepaidAmount: s.prepaidAmount || 0,
      prepaidByCard: s.prepaidByCard || false,
      prepaidCurrency: s.prepaidCurrency ?? null,
      prepaidCurrencyAmount: s.prepaidCurrencyAmount ?? null,
      prepaidRate: s.prepaidRate ?? null,
      ...servicemanAssignment(s),
    })),
  };
}

/**
 * Только изменённое по сравнению с сохранённой записью: то, что за это время поправил
 * другой сотрудник (примечание, дату), не перезаписывается прежним
 */
export function recordChanges(data: RecordFormData, record: CrmRecord): Partial<CreateRecordDto> {
  const next = buildRecordPayload(data, record.clientId);
  const saved = buildRecordPayload(recordToFormData(record), record.clientId);
  const changed = (Object.keys(next) as (keyof CreateRecordDto)[])
    .filter(key => JSON.stringify(next[key]) !== JSON.stringify(saved[key]));
  return Object.fromEntries(changed.map(key => [key, next[key]]));
}

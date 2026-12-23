import { describe, expect, it } from 'vitest';
import { emptyFormData, RecordFormData, SelectedService } from './types';
import { buildRecordPayload, isRescheduled, missingClientFields, scheduledAtIso, servicemanAssignment } from './recordForm';

const item = (over: Partial<SelectedService> = {}): SelectedService => ({
  serviceId: 's1', serviceName: 'Услуга', categoryName: 'Кат', price: 100, quantity: 1, estimatedTime: 30, ...over,
});

const filled: RecordFormData = {
  ...emptyFormData,
  clientName: 'Иван',
  clientPhone: '+375 (29) 123-45-67',
  carBrandId: 'b', carBrand: 'BMW', carModelId: 'm', carModel: 'X5', carYear: '2020',
  date: new Date(2025, 4, 10).toISOString(),
  time: '14:30',
  serviceman: 'Вася',
};

describe('missingClientFields', () => {
  it('всё заполнено', () => {
    expect(missingClientFields(filled)).toEqual([]);
  });
  it('пустая форма — все обязательные поля по порядку', () => {
    expect(missingClientFields({ ...emptyFormData, time: '' })).toEqual([
      'ФИО клиента', 'номер телефона', 'марка автомобиля', 'модель автомобиля', 'год автомобиля', 'дата', 'время',
    ]);
  });
  it('юр. лицу нужна гарантия на работу', () => {
    expect(missingClientFields({ ...filled, isLegalEntity: true })).toEqual(['гарантия на работу']);
    expect(missingClientFields({ ...filled, isLegalEntity: true, legalWarranty: '1 месяц' })).toEqual([]);
  });
});

describe('servicemanAssignment', () => {
  it('не задано — поля не отправляются (сервер сохранит прежнее)', () => {
    expect(servicemanAssignment(item())).toEqual({});
  });
  it('разделение отправляется без одиночного исполнителя', () => {
    const split = [{ name: 'A', amount: 1 }, { name: 'B', amount: 2 }];
    expect(servicemanAssignment(item({ servicemanSplit: split, servicemanName: 'X' })))
      .toEqual({ servicemanName: null, servicemanSplit: split });
  });
  it('выбран исполнитель или назначение снято', () => {
    expect(servicemanAssignment(item({ servicemanName: 'Петя' }))).toEqual({ servicemanName: 'Петя', servicemanSplit: null });
    expect(servicemanAssignment(item({ servicemanName: null }))).toEqual({ servicemanName: null, servicemanSplit: null });
  });
});

describe('scheduledAtIso', () => {
  it('ставит время записи на выбранную дату (локальная зона)', () => {
    const iso = scheduledAtIso(new Date(2025, 4, 10).toISOString(), '09:05');
    const d = new Date(iso);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2025, 4, 10, 9, 5]);
  });
});

describe('buildRecordPayload', () => {
  it('собирает авто, время и позиции с предоплатой по умолчанию', () => {
    const payload = buildRecordPayload({ ...filled, services: [item({ quantity: 2 })] }, 'client-1');
    expect(payload.clientId).toBe('client-1');
    expect(payload.car).toMatchObject({ brand: 'BMW', brandId: 'b', model: 'X5', modelId: 'm', year: '2020' });
    expect(payload.serviceman).toBe('Вася');
    expect(new Date(payload.scheduledAt).getHours()).toBe(14);
    expect(payload.items).toEqual([{
      serviceId: 's1', price: 100, quantity: 2, equipmentId: undefined, warrantyServiceman: null, side: null,
      prepaidAmount: 0, prepaidByCard: false, prepaidCurrency: null, prepaidCurrencyAmount: null, prepaidRate: null,
    }]);
  });
});

describe('isRescheduled', () => {
  const now = new Date(2025, 4, 1);
  const original = { status: 'ACTIVE' as const, scheduledAt: scheduledAtIso(filled.date, filled.time) };
  it('время то же — не перенос', () => {
    expect(isRescheduled(filled, original, now)).toBe(false);
  });
  it('другое время активной записи — перенос', () => {
    expect(isRescheduled({ ...filled, time: '15:00' }, original, now)).toBe(true);
  });
  it('закрытая запись или прошедшее время — без SMS', () => {
    expect(isRescheduled({ ...filled, time: '15:00' }, { ...original, status: 'CLOSED' }, now)).toBe(false);
    expect(isRescheduled({ ...filled, time: '15:00' }, original, new Date(2025, 5, 1))).toBe(false);
  });
});

describe('гарантийная услуга', () => {
  const service = { serviceId: 'g1', serviceName: 'Гарантия', categoryName: '', price: 0, quantity: 1, estimatedTime: 0, warrantyServiceman: 'Иван' };
  const payloadOf = (isWarranty: boolean) =>
    buildRecordPayload({ ...filled, services: [{ ...service, isWarranty }] }, 'c1').items[0].warrantyServiceman;

  it('«Чья гарантия» уходит на сервер только у гарантийной услуги', () => {
    expect(payloadOf(true)).toBe('Иван');
    expect(payloadOf(false)).toBeNull();
  });
});

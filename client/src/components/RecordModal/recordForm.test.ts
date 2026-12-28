import { describe, expect, it } from 'vitest';
import type { Car } from '@/types';
import { emptyFormData, RecordFormData, SelectedService } from './types';
import { buildRecordPayload, carToPreselect, errorNames, formErrors, isRescheduled, scheduledAtIso, servicemanAssignment } from './recordForm';

const item = (over: Partial<SelectedService> = {}): SelectedService => ({
  key: 'k1', serviceId: 's1', serviceName: 'Услуга', categoryName: 'Кат', price: 100, quantity: 1, estimatedTime: 30, ...over,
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

describe('formErrors', () => {
  const ready = { ...filled, services: [item()] };
  it('всё заполнено', () => {
    expect(formErrors(ready)).toEqual({});
  });
  it('пустая форма — все обязательные поля по порядку', () => {
    expect(errorNames(formErrors({ ...emptyFormData, time: '' })))
      .toBe('телефон, ФИО, марка, модель, год, дата, время, услуги');
  });
  it('юр. лицу нужна гарантия на работу', () => {
    expect(formErrors({ ...ready, isLegalEntity: true })).toHaveProperty('legalWarranty');
    expect(formErrors({ ...ready, isLegalEntity: true, legalWarranty: '1 месяц' })).toEqual({});
  });
  it('сторона обязательна, кроме закрытой сделки', () => {
    const noSide = { ...ready, services: [item({ bySides: true })] };
    expect(formErrors(noSide)).toHaveProperty('sides');
    expect(formErrors(noSide, true)).toEqual({});
    expect(formErrors({ ...ready, services: [item({ bySides: true, side: 'LEFT' })] })).toEqual({});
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
  const service = { key: 'k1', serviceId: 'g1', serviceName: 'Гарантия', categoryName: '', price: 0, quantity: 1, estimatedTime: 0, warrantyServiceman: 'Иван' };
  const payloadOf = (isWarranty: boolean) =>
    buildRecordPayload({ ...filled, services: [{ ...service, isWarranty }] }, 'c1').items[0].warrantyServiceman;

  it('«Чья гарантия» уходит на сервер только у гарантийной услуги', () => {
    expect(payloadOf(true)).toBe('Иван');
    expect(payloadOf(false)).toBeNull();
  });
});

describe('carToPreselect', () => {
  const car = (over: Partial<Car> = {}): Car => ({ id: 'c1', clientId: 'k', brand: 'BMW', brandId: 'b', model: 'X5', modelId: 'm', year: '2020', ...over });
  it('единственная машина клиента — сразу', () => {
    expect(carToPreselect(emptyFormData, [car()])?.id).toBe('c1');
  });
  it('машин несколько или единственной нет в справочнике — выбирает администратор', () => {
    expect(carToPreselect(emptyFormData, [car(), car({ id: 'c2' })])).toBeUndefined();
    expect(carToPreselect(emptyFormData, [car({ brandId: 'legacy-bmw' })])).toBeUndefined();
  });
  it('авто уже указано — берётся такая же, другая не подставляется', () => {
    expect(carToPreselect(filled, [car({ id: 'c2', modelId: 'other' }), car()])?.id).toBe('c1');
    expect(carToPreselect(filled, [car({ modelId: 'other' })])).toBeUndefined();
    expect(carToPreselect({ ...filled, carId: 'c9' }, [car()])).toBeUndefined();
  });
});

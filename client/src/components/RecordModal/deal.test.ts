import { describe, expect, it } from 'vitest';
import type { Record as CrmRecord, RecordItem } from '@/types';
import {
  actLinesOf, actLinesTotal, correctedActRecord, dealErrors, dealFormData, dealPayload, dealPayment, draftRecord, initialDeal,
} from './deal';
import { addService, itemNetProfit, withMainServiceman } from './calc';
import { recordChanges, recordToFormData } from './recordForm';

type ItemPatch = Omit<Partial<RecordItem>, 'service'> & { service?: Partial<RecordItem['service']> };

const item = (patch: ItemPatch = {}): RecordItem => ({
  id: 'i1', serviceId: 's1', price: 100, quantity: 1, ...patch,
  service: {
    id: 's1', name: 'Услуга', categoryId: 'c1', standardPrice: 100, estimatedTime: 30, isActive: true,
    category: { id: 'c1', name: 'Фары', services: [] }, ...patch.service,
  } as RecordItem['service'],
});

const record = (patch: Partial<CrmRecord> = {}): CrmRecord => ({
  id: 'r1', clientId: 'c1', carId: 'car1', status: 'ACTIVE', scheduledAt: '2026-12-01T10:00:00.000Z',
  serviceman: 'Иван', clientSourceId: 'src', notes: 'старое',
  client: { id: 'c1', name: 'Клиент', phone: '+375 (29) 123-45-67' },
  car: { id: 'car1', clientId: 'c1', brand: 'BMW', brandId: 'b', model: 'X5', modelId: 'm', year: '2020' },
  items: [item()], ...patch,
} as CrmRecord);

const rules = { closed: false, withCash: true, hasEmployees: true };
const check = (r: CrmRecord, over: Partial<typeof rules> = {}) =>
  dealErrors(dealFormData(r), r, initialDeal(r), { ...rules, ...over });

describe('dealErrors', () => {
  it('всё заполнено — закрывать можно', () => {
    expect(check(record()).names).toEqual([]);
  });

  it('нет сотрудника, модуля, стороны и источника — всё в списке, строки подсвечены', () => {
    const r = record({
      serviceman: undefined, clientSourceId: null,
      items: [item({ service: { hasEquipment: true, bySides: true } }), item({ id: 'i2', service: { isProduct: true } })],
    });
    const errors = check(r);
    expect(errors.names).toEqual(['сотрудник', 'модуль — Услуга', 'сторона — Услуга', 'источник клиента']);
    expect(errors.rows).toEqual({ i1: { performer: true, equipment: true, side: true } });
  });

  it('у закрытой сделки требуется только сотрудник, в облегчённом режиме — модуль и сторона', () => {
    const r = record({ serviceman: undefined, clientSourceId: null, items: [item({ service: { hasEquipment: true, bySides: true } })] });
    expect(check(r, { closed: true }).names).toEqual(['сотрудник']);
    expect(check(r, { withCash: false }).names).toEqual(['модуль — Услуга', 'сторона — Услуга']);
  });

  it('старую запись без года и с коротким номером закрыть можно, стереть ФИО или год — нет', () => {
    const old = record({ client: { id: 'c1', name: 'Клиент', phone: '123' } as never, car: { ...record().car, year: '' } });
    expect(check(old).names).toEqual([]);
    const r = record();
    const errors = dealErrors({ ...dealFormData(r), clientName: '', carYear: '' }, r, initialDeal(r), rules);
    expect(errors.names).toEqual(['ФИО', 'год']);
  });

  it('последнюю услугу убрали', () => {
    const r = record();
    expect(dealErrors({ ...dealFormData(r), services: [] }, r, initialDeal(r), rules).names).toEqual(['услуги']);
  });

  it('валюта без курса', () => {
    const r = record();
    const deal = { ...initialDeal(r), currencyParts: [{ currency: 'USD' as const, amount: 10, rate: 0 }] };
    expect(dealErrors(dealFormData(r), r, deal, rules).currency).toBeTruthy();
  });
});

describe('dealPayment', () => {
  const deal = initialDeal(record());
  const services = dealFormData(record({ items: [item({ price: 300, prepaidAmount: 100 })] })).services;

  it('физлицо — наличными, юрлицо — по РС, выбранное вручную главнее', () => {
    expect(dealPayment(services, deal)).toMatchObject({ total: 300, remaining: 200, rubles: 200, method: 'cash' });
    expect(dealPayment(services, deal, true).method).toBe('card');
    expect(dealPayment(services, { ...deal, method: 'cash' }, true).method).toBe('cash');
  });

  it('сумма или валюта изменились после разбивки — оплату выбирают заново', () => {
    const split = { ...deal, method: 'split' as const, split: { card: 50, of: 200 } };
    expect(dealPayment(services, split).method).toBe('split');
    expect(dealPayment(services.map(s => ({ ...s, price: 350 })), split).method).toBeNull();
    expect(dealPayment(services, { ...split, currencyParts: [{ currency: 'USD', amount: 10, rate: 3 }] }).method).toBeNull();
  });

  it('валютой дали больше — сдача, разбивка уже не нужна', () => {
    const p = dealPayment(services, { ...deal, method: 'split', split: { card: 50, of: 200 }, currencyParts: [{ currency: 'USD', amount: 100, rate: 3 }] });
    expect(p).toMatchObject({ rubles: -100, method: 'split' });
  });
});

describe('dealPayload', () => {
  it('основной сотрудник вписывается в услуги явно, выбранный другой остаётся', () => {
    const r = record({ items: [item(), item({ id: 'i2', servicemanName: 'Олег' }), item({ id: 'i3', service: { isProduct: true } })] });
    const { changes, itemIds, finalPrice } = dealPayload(dealFormData(r), r, initialDeal(r), true);
    expect(changes?.items?.map(i => i.servicemanName)).toEqual(['Иван', 'Олег', undefined]);
    expect(Object.keys(changes!)).toEqual(['items']);
    expect(itemIds).toEqual(['i1', 'i2', 'i3']);
    expect(finalPrice).toBe(300);
  });

  it('добавленная в окне сделки услуга тоже получает основного сотрудника', () => {
    const r = record();
    const data = dealFormData(r);
    const services = addService(data.services, { ...item().service, id: 's2' }, 'Фары');
    expect(dealPayload({ ...data, services }, r, initialDeal(r), true).changes?.items?.[1].servicemanName).toBe('Иван');
  });

  it('частями: наличные — остаток после безнала; в облегчённом режиме — только РС', () => {
    const r = record();
    const deal = { ...initialDeal(r), method: 'split' as const, split: { card: 40.2, of: 100 } };
    expect(dealPayload(dealFormData(r), r, deal, true)).toMatchObject({ isPaidByBankTransfer: false, splitCashAmount: 59.8, splitCardAmount: 40.2 });
    const lite = dealPayload(dealFormData(r), r, deal, false);
    expect(lite.isPaidByBankTransfer).toBe(true);
    expect(lite).not.toHaveProperty('splitCardAmount');
  });

  it('закрытая сделка открывается с прежней оплатой', () => {
    const r = record({
      status: 'CLOSED', items: [item({ servicemanName: 'Иван' })],
      deal: { id: 'd', recordId: 'r1', finalPrice: 100, isPaidByBankTransfer: false, splitCashAmount: 60, splitCardAmount: 40, closedAt: '', equipment: [] },
    });
    const payload = dealPayload(dealFormData(r), r, initialDeal(r), true);
    expect(payload).toMatchObject({ splitCashAmount: 60, splitCardAmount: 40, changes: {} });
  });
});

describe('recordChanges', () => {
  it('отправляется только изменённое', () => {
    const r = record();
    expect(recordChanges(recordToFormData(r), r)).toEqual({});
    expect(recordChanges({ ...recordToFormData(r), clientNotes: 'новое' }, r)).toEqual({ notes: 'новое' });
  });
});

describe('позиции', () => {
  it('смена основного: за ним идут его услуги, чужие, разделённые и товары — нет', () => {
    const [s] = dealFormData(record()).services;
    const pair = [{ name: 'Иван', amount: 1 }, { name: 'Олег', amount: 1 }];
    const rows = [s, { ...s, servicemanName: 'Олег' }, { ...s, servicemanSplit: pair }, { ...s, servicemanName: undefined }];
    expect(withMainServiceman(rows, 'Иван', 'Пётр').map(x => x.servicemanName)).toEqual(['Пётр', 'Олег', 'Иван', undefined]);
    expect(withMainServiceman(rows, 'Иван', '')).toBe(rows);
  });

  it('у закрытой сделки прибыль — от цены модуля при закрытии, у другого модуля — от нынешней', () => {
    const lamps = [{ id: 'e1', name: 'A', retailPrice: 500 }, { id: 'e2', name: 'B', retailPrice: 300 }];
    const [s] = dealFormData(record({
      items: [item({ price: 900, equipmentId: 'e1', equipmentCost: 200, service: { hasEquipment: true } })],
    })).services;
    expect(itemNetProfit(s, lamps)).toBe(700);
    expect(itemNetProfit({ ...s, equipmentId: 'e2' }, lamps)).toBe(600);
  });
});

describe('исправленный акт', () => {
  const lamp = { id: 'e1', name: 'Bi-LED', warranty: '2 года' };
  const r = record({ items: [item({ id: 'a', price: 50, quantity: 2, equipmentId: 'e1', equipment: lamp }), item({ id: 'b', price: 300 })] });
  const data = { ...dealFormData(r), clientName: 'Новое имя' };
  const draft = draftRecord({ ...data, services: data.services.map(s => (s.key === 'b' ? { ...s, price: 350 } : s)) }, r, initialDeal(r), [], []);

  it('позиции и клиент — из окна сделки, а не из сохранённой записи', () => {
    expect(actLinesOf(draft).map(l => l.amount)).toEqual([100, 350]);
    expect(draft.client.name).toBe('Новое имя');
  });

  it('убранная позиция и её модуль не попадают в акт, итог — по новым суммам', () => {
    const lines = [{ itemId: 'a', included: true, amount: 150 }, { itemId: 'b', included: false, amount: 350 }];
    expect(actLinesTotal(lines)).toBe(150);
    const act = correctedActRecord(draft, lines);
    expect(act.items.map(i => [i.id, i.price, i.quantity])).toEqual([['a', 75, 2]]);
    expect(act.deal?.finalPrice).toBe(150);
    expect(act.deal?.equipment).toEqual([{ equipment: lamp }]);
    expect(draft.items).toHaveLength(2);
  });
});

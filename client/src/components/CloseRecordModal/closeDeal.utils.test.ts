import { describe, expect, it } from 'vitest';
import type { Record, RecordItem } from '@/types';
import {
  ItemRow, actLinesOf, applyMainServiceman, actLinesTotal, buildItemRows, correctedActRecord, itemsMissingServiceman, paymentTotals,
  splitPayment, validateSplit,
} from './closeDeal.utils';

type ItemPatch = Omit<Partial<RecordItem>, 'service'> & { service?: Partial<RecordItem['service']> };

const item = (patch: ItemPatch = {}): RecordItem => ({
  id: 'i1',
  serviceId: 's1',
  price: 100,
  quantity: 1,
  ...patch,
  service: {
    id: 's1', name: 'Услуга', categoryId: 'c1', standardPrice: 100, estimatedTime: 30, isActive: true,
    category: { id: 'c1', name: 'Фары', services: [] },
    ...patch.service,
  } as RecordItem['service'],
});

const record = (items: RecordItem[]): Pick<Record, 'items' | 'serviceman'> => ({ items, serviceman: 'Иван' });

const row = (patch: Partial<ItemRow> = {}): ItemRow => ({
  serviceId: 's1', itemId: 'i1', serviceName: 'Услуга', categoryName: '', price: 100, quantity: 1,
  estimatedTime: 0, netProfit: 100, servicemanName: 'Иван', hasEquipment: false, isProduct: false, isWarranty: false, warrantyServiceman: null,
  split: null, prepaidAmount: 0, prepaidByCard: false,
  prepaidCurrency: null, prepaidCurrencyAmount: null, prepaidRate: null, ...patch,
});

describe('buildItemRows', () => {
  it('по умолчанию ставит исполнителя записи и считает прибыль как сумму позиции', () => {
    const [r] = buildItemRows(record([item({ price: 50, quantity: 3 })]));
    expect(r.servicemanName).toBe('Иван');
    expect(r.netProfit).toBe(150);
    expect(r.categoryName).toBe('Фары');
  });

  it('валютная предоплата остаётся валютной', () => {
    const prepaid = { prepaidAmount: 300, prepaidCurrency: 'USD' as const, prepaidCurrencyAmount: 100, prepaidRate: 3 };
    expect(buildItemRows(record([item(prepaid)]))[0]).toMatchObject(prepaid);
  });

  it('вычитает розничную цену оборудования из прибыли', () => {
    const [r] = buildItemRows(record([item({
      price: 500,
      service: { hasEquipment: true },
      equipment: { id: 'e1', name: 'Модуль', retailPrice: 200 },
      equipmentId: 'e1',
    })]));
    expect(r.netProfit).toBe(300);
    expect(r.equipmentId).toBe('e1');
  });

  it('у товара нет прибыли и сотрудника', () => {
    const [r] = buildItemRows(record([item({ service: { isProduct: true }, servicemanName: 'Пётр' })]));
    expect(r.netProfit).toBe(0);
    expect(r.servicemanName).toBe('');
    expect(r.split).toBeNull();
  });

  it('сохраняет разделение и тогда оставляет сотрудника пустым', () => {
    const split = [{ name: 'А', amount: 50 }, { name: 'Б', amount: 50 }];
    const [r] = buildItemRows(record([item({ servicemanSplit: split, servicemanName: 'А' })]));
    expect(r.split).toEqual(split);
    expect(r.servicemanName).toBe('');
  });

  it('берёт сохранённого сотрудника позиции вместо исполнителя записи', () => {
    const [r] = buildItemRows(record([item({ servicemanName: 'Пётр' })]));
    expect(r.servicemanName).toBe('Пётр');
  });
});

describe('itemsMissingServiceman', () => {
  it('находит только услуги без сотрудника и без разделения', () => {
    const rows = [
      row({ itemId: 'a', servicemanName: '' }),
      row({ itemId: 'b', servicemanName: '', isProduct: true }),
      row({ itemId: 'c', servicemanName: '', split: [{ name: 'А', amount: 1 }, { name: 'Б', amount: 1 }] }),
      row({ itemId: 'd' }),
    ];
    expect(itemsMissingServiceman(rows).map(r => r.itemId)).toEqual(['a']);
  });
});

describe('applyMainServiceman', () => {
  const names = (rows: ItemRow[]) => rows.map(r => r.servicemanName);
  const pair = [{ name: 'А', amount: 1 }, { name: 'Б', amount: 1 }];

  it('без основного и без сотрудников — проставляет во все услуги', () => {
    const rows = [row({ itemId: 'a', servicemanName: '' }), row({ itemId: 'b', servicemanName: '' })];
    expect(names(applyMainServiceman(rows, '', 'Пётр'))).toEqual(['Пётр', 'Пётр']);
  });

  it('без основного — заполняет только пустые', () => {
    const rows = [row({ itemId: 'a', servicemanName: '' }), row({ itemId: 'b', servicemanName: 'Иван' })];
    expect(names(applyMainServiceman(rows, '', 'Пётр'))).toEqual(['Пётр', 'Иван']);
  });

  it('все распределены — ничего не меняет', () => {
    const rows = [row({ itemId: 'a', servicemanName: 'Иван' }), row({ itemId: 'b', servicemanName: 'Олег' })];
    expect(names(applyMainServiceman(rows, '', 'Пётр'))).toEqual(['Иван', 'Олег']);
  });

  it('смена основного — меняет позиции прежнего основного, остальных не трогает', () => {
    const rows = [row({ itemId: 'a', servicemanName: 'Иван' }), row({ itemId: 'b', servicemanName: 'Олег' })];
    expect(names(applyMainServiceman(rows, 'Иван', 'Пётр'))).toEqual(['Пётр', 'Олег']);
  });

  it('товары, разделённые услуги и очистка основного не меняются', () => {
    const rows = [
      row({ itemId: 'a', servicemanName: '', isProduct: true }),
      row({ itemId: 'b', servicemanName: '', split: pair }),
    ];
    expect(names(applyMainServiceman(rows, '', 'Пётр'))).toEqual(['', '']);
    const filled = [row({ servicemanName: 'Иван' })];
    expect(applyMainServiceman(filled, 'Иван', '')).toBe(filled);
  });
});

describe('paymentTotals', () => {
  it('раскладывает предоплату по способу и считает остаток', () => {
    const t = paymentTotals([
      row({ price: 100, quantity: 2, prepaidAmount: 50 }),
      row({ price: 300, prepaidAmount: 100, prepaidByCard: true }),
    ]);
    expect(t).toEqual({
      total: 500, prepaidCash: 50, prepaidCard: 100, totalPrepaid: 150, remaining: 350, rubleRemaining: 350,
    });
  });

  it('остаток не уходит в минус, а валюта может дать сдачу', () => {
    expect(paymentTotals([row({ price: 100, prepaidAmount: 150 })]).remaining).toBe(0);
    expect(paymentTotals([row({ price: 100 })], 120.555).rubleRemaining).toBe(-20.56);
  });
});

describe('splitPayment', () => {
  it('без разбивки или без рублёвого остатка ничего не отправляет', () => {
    expect(splitPayment(100, null)).toEqual({});
    expect(splitPayment(0, 50)).toEqual({});
  });

  it('наличные — остаток после безнала', () => {
    expect(splitPayment(100.5, 40.2)).toEqual({ splitCashAmount: 60.3, splitCardAmount: 40.2 });
  });
});

describe('validateSplit', () => {
  it('требует минимум двух сотрудников с именем', () => {
    expect(validateSplit([{ name: 'А', amount: 10 }, { name: '', amount: 5 }], 100)).toEqual({ ok: false, reason: 'tooFew' });
  });

  it('не даёт разделить больше чистой прибыли (с допуском в копейку)', () => {
    expect(validateSplit([{ name: 'А', amount: 60 }, { name: 'Б', amount: 41 }], 100))
      .toEqual({ ok: false, reason: 'exceeds', total: 101 });
    expect(validateSplit([{ name: 'А', amount: 60 }, { name: 'Б', amount: 40.005 }], 100).ok).toBe(true);
  });

  it('отбрасывает строки без имени', () => {
    const res = validateSplit([{ name: 'А', amount: 50 }, { name: '', amount: 0 }, { name: 'Б', amount: 50 }], 100);
    expect(res).toEqual({ ok: true, entries: [{ name: 'А', amount: 50 }, { name: 'Б', amount: 50 }] });
  });
});

describe('исправленный акт', () => {
  const lamp = { id: 'e1', name: 'Bi-LED', warranty: '2 года' };
  const full = {
    id: 'r1', defects: 'старое', items: [
      item({ id: 'a', price: 50, quantity: 2, equipment: lamp }),
      item({ id: 'b', price: 300, equipment: { id: 'e2', name: 'Линза' } }),
    ],
  } as unknown as Record;

  it('строки по умолчанию — все позиции с их суммами', () => {
    expect(actLinesOf(full)).toEqual([
      { itemId: 'a', included: true, amount: 100 },
      { itemId: 'b', included: true, amount: 300 },
    ]);
  });

  it('убранная позиция и её модуль не попадают в акт, итог — по новым суммам', () => {
    const lines = [{ itemId: 'a', included: true, amount: 150 }, { itemId: 'b', included: false, amount: 300 }];
    expect(actLinesTotal(lines)).toBe(150);
    const act = correctedActRecord(full, lines, { warranty: '1 месяц', defects: '' });
    expect(act.items.map(i => [i.id, i.price, i.quantity])).toEqual([['a', 75, 2]]);
    expect(act.deal?.finalPrice).toBe(150);
    expect(act.deal?.warranty).toBe('1 месяц');
    expect(act.deal?.equipment).toEqual([{ equipment: lamp }]);
    expect(act.defects).toBeUndefined();
    // Исходная запись не меняется
    expect(full.items).toHaveLength(2);
  });
});

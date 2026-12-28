import type { CloseDealDto } from '@/api/records.api';
import { currencyPartsByn, currencyPartsValid } from '@/components/CurrencyConverter';
import type { CurrencyPart, Deal, Equipment, Record as CrmRecord, RecordItem, Service } from '@/types';
import { roundMoney } from '@/utils/formatters';
import { DEFAULT_WARRANTY } from '@/utils/print/warranty';
import { hasSplit, servicesTotals } from './calc';
import { buildRecordPayload, FIELD_NAMES, formErrors, FormErrors, FormField, recordChanges, recordToFormData } from './recordForm';
import type { RecordFormData, SelectedService } from './types';

export type PaymentMethod = 'cash' | 'card' | 'split';

/** Данные сделки — то, чего нет в самой записи */
export interface DealForm {
  defects: string;
  recommendations: string;
  warranty?: string;
  /** Не выбирали — как обычно: юрлицо платит по РС, физлицо наличными */
  method?: PaymentMethod;
  /** Раздельная оплата: безнал и рублёвый остаток, от которого его считали */
  split: { card: number; of: number } | null;
  currencyParts: CurrencyPart[];
}

/** Запись → форма: сотрудник, стоящий по умолчанию, вписан в услуги явно — от него считается зарплата */
export function dealFormData(record: CrmRecord): RecordFormData {
  const data = recordToFormData(record);
  return { ...data, services: withPerformers(data.services, data.serviceman) };
}

const withPerformers = (services: SelectedService[], main: string) => services.map(s =>
  (s.isProduct || hasSplit(s) || s.servicemanName || !main ? s : { ...s, servicemanName: main }));

export function initialDeal(record: CrmRecord): DealForm {
  const { deal } = record;
  // Недостатки могли записать в карточке до закрытия; у юрлица гарантия уже указана в договоре
  if (!deal) {
    return {
      defects: record.defects || '',
      recommendations: '',
      warranty: (record.isLegalEntity && record.legalWarranty) || DEFAULT_WARRANTY,
      split: null,
      currencyParts: [],
    };
  }
  const split = deal.splitCardAmount != null
    ? { card: deal.splitCardAmount, of: roundMoney(deal.splitCardAmount + (deal.splitCashAmount ?? 0)) } : null;
  return {
    defects: record.defects || '',
    recommendations: deal.recommendations || '',
    warranty: deal.warranty || undefined,
    method: split ? 'split' : deal.isPaidByBankTransfer ? 'card' : 'cash',
    split,
    currencyParts: deal.currencyPayments ?? [],
  };
}

export interface DealPayment {
  total: number;
  /** К оплате после предоплаты */
  remaining: number;
  currencyByn: number;
  /** Рублями после валюты; меньше нуля — сдача клиенту */
  rubles: number;
  /** null — способ нужно выбрать: сумма изменилась, и прежняя разбивка на нал и безнал не сходится */
  method: PaymentMethod | null;
}

export function dealPayment(services: SelectedService[], deal: DealForm, isLegalEntity = false): DealPayment {
  const { total, remaining: rest } = servicesTotals(services);
  const remaining = roundMoney(Math.max(0, rest));
  const currencyByn = currencyPartsByn(deal.currencyParts);
  const rubles = roundMoney(remaining - currencyByn);
  const method = deal.method ?? (isLegalEntity ? 'card' : 'cash');
  const stale = method === 'split' && rubles > 0 && deal.split?.of !== rubles;
  return { total: roundMoney(total), remaining, currencyByn, rubles, method: stale ? null : method };
}

// ─── Чего не хватает ───────────────────────────────

export interface RowErrors {
  side?: boolean;
  equipment?: boolean;
  performer?: boolean;
}

export interface DealErrors {
  form: FormErrors;
  serviceman?: string;
  source?: string;
  currency?: string;
  payment?: string;
  rows: { [key: string]: RowErrors };
  /** Список незаполненного — для подсказки и счётчика «Осталось указать» */
  names: string[];
}

export interface DealRules {
  /** Правка закрытой сделки: источник, модуль и сторону у прошлых услуг могли не указывать */
  closed: boolean;
  /** Облегчённый режим: без источника, сотрудников и выбора оплаты */
  withCash: boolean;
  hasEmployees: boolean;
}

const CAR_FIELDS = ['carBrandId', 'carModelId', 'carGenerationId', 'carYear'] as const;

/**
 * Поля самой записи проверяются, только если их правили: старую запись без года или с неполным
 * номером закрыть можно, а стереть их при закрытии — нет
 */
function changedFormErrors(data: RecordFormData, saved: RecordFormData): FormErrors {
  const errors = formErrors(data, true);
  const carChanged = data.carId !== saved.carId || CAR_FIELDS.some(f => data[f] !== saved[f]);
  const keep = (field: FormField) => {
    if (field === 'services') return true;
    // Гарантию юрлица в окне сделки заменяет гарантия самой сделки
    if (field === 'legalWarranty' || field === 'sides') return false;
    if ((CAR_FIELDS as readonly string[]).includes(field)) return carChanged;
    return data[field] !== saved[field];
  };
  return Object.fromEntries((Object.keys(errors) as FormField[]).filter(keep).map(f => [f, errors[f]]));
}

export function dealErrors(data: RecordFormData, record: CrmRecord, deal: DealForm, rules: DealRules): DealErrors {
  const form = changedFormErrors(data, recordToFormData(record));
  const errors: DealErrors = { form, rows: {}, names: (Object.keys(form) as FormField[]).map(f => FIELD_NAMES[f]) };
  const row = (s: SelectedService, patch: RowErrors) => { errors.rows[s.key] = { ...errors.rows[s.key], ...patch }; };

  if (rules.withCash && rules.hasEmployees) {
    const missing = data.services.filter(s => !s.isProduct && !hasSplit(s) && !s.servicemanName && !data.serviceman);
    missing.forEach(s => row(s, { performer: true }));
    if (missing.length > 0) {
      errors.serviceman = 'Выберите сотрудника';
      errors.names.push('сотрудник');
    }
  }
  if (!rules.closed) {
    for (const s of data.services) {
      if (s.hasEquipment && !s.equipmentId) {
        row(s, { equipment: true });
        errors.names.push(`модуль — ${s.serviceName}`);
      }
      if (s.bySides && !s.side) {
        row(s, { side: true });
        errors.names.push(`сторона — ${s.serviceName}`);
      }
    }
    if (rules.withCash && !data.clientSourceId) {
      errors.source = 'Укажите, откуда клиент узнал о нас';
      errors.names.push('источник клиента');
    }
  }
  if (rules.withCash) {
    if (!currencyPartsValid(deal.currencyParts)) {
      errors.currency = 'Укажите сумму и курс валюты';
      errors.names.push('сумма в валюте');
    }
    if (dealPayment(data.services, deal, data.isLegalEntity).method === null) {
      errors.payment = 'Сумма изменилась — укажите оплату заново';
      errors.names.push('способ оплаты');
    }
  }
  return errors;
}

// ─── Сохранение ────────────────────────────────────

export function dealPayload(data: RecordFormData, record: CrmRecord, deal: DealForm, withCash: boolean): CloseDealDto {
  const { total, rubles, method } = dealPayment(data.services, deal, data.isLegalEntity);
  return {
    finalPrice: total,
    // Пустая строка очищает недостатки в записи
    defects: deal.defects,
    recommendations: deal.recommendations || undefined,
    warranty: deal.warranty || undefined,
    isPaidByBankTransfer: !withCash || method === 'card',
    ...(withCash && method === 'split' && deal.split && rubles > 0 && {
      splitCashAmount: roundMoney(rubles - deal.split.card), splitCardAmount: deal.split.card,
    }),
    currencyPayments: withCash ? deal.currencyParts : [],
    changes: recordChanges({ ...data, services: withPerformers(data.services, data.serviceman) }, record),
    itemIds: record.items.map(i => i.id),
  };
}

// ─── Исправленный акт при раздельной оплате ────────

/** Запись, какой она станет после сохранения, — для печати до закрытия сделки */
export function draftRecord(
  data: RecordFormData, record: CrmRecord, deal: DealForm, services: Service[], equipment: Equipment[],
): CrmRecord & { deal: Deal } {
  const fields = buildRecordPayload(data, record.clientId);
  const items = data.services.map((s): RecordItem => {
    const saved = record.items.find(i => i.id === s.key);
    const service = saved?.service ?? services.find(x => x.id === s.serviceId);
    return {
      ...saved,
      id: s.key,
      serviceId: s.serviceId,
      price: s.price,
      quantity: s.quantity,
      side: s.side,
      equipmentId: s.equipmentId,
      equipment: s.equipmentId
        ? (saved?.equipment?.id === s.equipmentId ? saved.equipment : equipment.find(e => e.id === s.equipmentId)) ?? null
        : null,
      service: { ...service, id: s.serviceId, name: s.serviceName } as RecordItem['service'],
    };
  });
  return {
    ...record,
    ...fields,
    client: { ...record.client, name: data.clientName, phone: data.clientPhone },
    car: { ...record.car, ...fields.car, id: fields.car.id ?? record.car.id },
    items,
    defects: deal.defects || undefined,
    deal: {
      id: record.deal?.id ?? '',
      recordId: record.id,
      isPaidByBankTransfer: false,
      closedAt: record.deal?.closedAt ?? new Date().toISOString(),
      finalPrice: servicesTotals(data.services).total,
      recommendations: deal.recommendations || undefined,
      warranty: deal.warranty || undefined,
      equipment: [],
    },
  };
}

/** Строка исправленного акта: позиция записи, в акте ли она и её сумма (цена × кол-во) */
export interface ActLine {
  itemId: string;
  included: boolean;
  amount: number;
}

export const actLinesOf = (record: Pick<CrmRecord, 'items'>): ActLine[] =>
  record.items.map(i => ({ itemId: i.id, included: true, amount: roundMoney(i.price * i.quantity) }));

export const actLinesTotal = (lines: ActLine[]) =>
  roundMoney(lines.reduce((s, l) => s + (l.included ? l.amount : 0), 0));

/**
 * Запись для печати исправленного акта: только оставленные позиции с новыми суммами, итог — их сумма,
 * модули — оставленных позиций. Нигде не сохраняется
 */
export function correctedActRecord(record: CrmRecord & { deal: Deal }, lines: ActLine[]): CrmRecord {
  const items = record.items.flatMap(item => {
    const line = lines.find(l => l.itemId === item.id);
    return line?.included ? [{ ...item, price: line.amount / item.quantity }] : [];
  });
  const equipment = [...new Map(items.flatMap(i => (i.equipment ? [[i.equipment.id, i.equipment] as const] : []))).values()];
  return {
    ...record,
    items,
    deal: { ...record.deal, finalPrice: actLinesTotal(lines), equipment: equipment.map(e => ({ equipment: e })) },
  };
}

import { Request, Response, NextFunction } from 'express';
import { recordsService } from '../services/records.service';
import { opportunitiesService } from '../services/opportunities.service';
import { smsService } from '../services/sms.service';
import { prisma } from '../prisma/client';
import { hasRole, ROLES } from '../utils/roles';
import { z } from 'zod';
import { parse, money, dateString } from '../middleware/validate';
import { isLiteMode } from '../utils/liteMode';
import { cashlessCancel, cashlessClose, cashlessItems } from '../services/liteMode.logic';

const text = (max: number) => z.string().max(max).nullable().optional();
// null от клиента = поле не задано (иначе z.coerce превратил бы null в 0 или "null")
const nullToUndefined = <T extends z.ZodTypeAny>(schema: T) => z.preprocess(v => (v === null ? undefined : v), schema);
const nameOrNull = z.preprocess(v => (v === '' ? null : v), z.string().trim().max(150).nullable().optional());

const splitSchema = z.array(z.object({
  name: z.string().trim().min(1).max(150),
  amount: z.coerce.number().finite(),
  // Пара разделена по сторонам: кто делал левую, кто правую
  side: z.enum(['LEFT', 'RIGHT']).optional(),
})).max(20).nullable().optional();

const itemSchema = z.object({
  serviceId: z.string().min(1, 'Не выбрана услуга'),
  price: money('Некорректная цена услуги'),
  quantity: z.coerce.number().int('Количество — целое число').min(1, 'Количество — от 1').max(10000),
  netProfit: nullToUndefined(z.coerce.number().finite().optional()),
  servicemanName: nameOrNull,
  warrantyServiceman: nameOrNull,
  equipmentId: z.preprocess(v => (v === '' || v === null ? undefined : v), z.string().max(100).optional()),
  servicemanSplit: splitSchema,
  side: z.enum(['LEFT', 'RIGHT', 'PAIR']).nullable().optional(),
  prepaidAmount: nullToUndefined(money('Некорректная предоплата').optional()),
  prepaidByCard: z.boolean().optional(),
  prepaidCurrency: z.enum(['USD', 'EUR']).nullable().optional(),
  prepaidCurrencyAmount: money('Некорректная сумма предоплаты в валюте').nullable().optional(),
  prepaidRate: z.coerce.number().positive().finite().nullable().optional(),
});

const carSchema = z.object({
  // Выбранная машина клиента — различает одинаковые машины без номера
  id: nullToUndefined(z.string().max(100).optional()),
  brand: z.string().trim().min(1, 'Не выбрана марка').max(100),
  brandId: z.coerce.string().min(1),
  model: z.string().trim().min(1, 'Не выбрана модель').max(100),
  modelId: z.coerce.string().min(1),
  generation: nullToUndefined(z.string().max(100).optional()),
  generationId: nullToUndefined(z.coerce.string().max(100).optional()),
  generationName: nullToUndefined(z.string().max(200).optional()),
  year: z.coerce.string().min(1, 'Укажите год').max(10),
  plateNumber: nullToUndefined(z.string().max(30).optional()),
  mileage: nullToUndefined(z.coerce.string().max(30).optional()),
});

const legalFields = {
  isLegalEntity: z.boolean().optional(),
  legalCompanyName: text(500), legalAddress: text(1000), legalActualAddress: text(1000), legalPostalAddress: text(1000),
  legalBankDetails: text(2000), legalBic: text(50), legalUnp: text(50), legalOkpo: text(50), legalPhone: text(100), legalEmail: text(200),
  legalRepresentativePosition: text(300), legalRepresentativePositionGenitive: text(300),
  legalRepresentative: text(300), legalRepresentativeGenitive: text(300), legalBasis: text(500), legalVin: text(50), legalEndDate: text(50), legalWarranty: text(100),
  executorSignatoryName: text(300), executorSignatoryNameGenitive: text(300),
  executorSignatoryPosition: text(300), executorSignatoryPositionGenitive: text(300), executorSignatoryBasis: text(500),
};

const recordFields = {
  clientId: z.string().min(1, 'Не выбран клиент'),
  car: carSchema,
  scheduledAt: dateString('Некорректная дата записи'),
  serviceman: nameOrNull,
  receptionist: nameOrNull,
  notes: z.string().max(5000).nullable().optional(),
  clientSourceId: z.preprocess(v => (v === '' ? null : v), z.string().max(100).nullable().optional()),
  items: z.array(itemSchema).max(200),
  ...legalFields,
};

const createSchema = z.object({
  ...recordFields,
  // Из чего оформлена запись: заявка с сайта или предложение ИИ-бота
  siteLeadId: z.string().max(100).optional(),
  bookingProposalId: z.string().max(100).optional(),
});
const updateSchema = z.object({
  ...recordFields,
  // Отправить клиенту SMS, если изменились дата или время
  notifyReschedule: z.boolean(),
}).omit({ clientId: true }).partial();

const closeSchema = z.object({
  finalPrice: money('Некорректная итоговая сумма'),
  defects: nullToUndefined(z.string().max(10000).optional()),
  recommendations: nullToUndefined(z.string().max(10000).optional()),
  warranty: nullToUndefined(z.string().max(1000).optional()),
  isPaidByBankTransfer: z.boolean().optional(),
  splitCashAmount: nullToUndefined(money().optional()),
  splitCardAmount: nullToUndefined(money().optional()),
  currencyPayments: z.array(z.object({
    currency: z.enum(['USD', 'EUR']),
    amount: z.coerce.number().positive().finite(),
    rate: z.coerce.number().positive().finite(),
  })).max(10).nullable().optional(),
  // Правки записи из окна сделки — сохраняются вместе с закрытием
  changes: updateSchema.omit({ notifyReschedule: true }).optional(),
  itemIds: z.array(z.string().max(100)).max(200).optional(),
});

const cancelSchema = z.object({
  retainedCashAmount: money().optional(),
  retainedCardAmount: money().optional(),
});

/**
 * Сотрудникам контакты клиента и реквизиты юрлица не показываются в интерфейсе — значит,
 * не должны уходить и в ответе API (иначе видны в инструментах разработчика).
 */
const LEGAL_KEYS = [
  'legalCompanyName', 'legalAddress', 'legalActualAddress', 'legalPostalAddress', 'legalBankDetails', 'legalBic',
  'legalUnp', 'legalOkpo', 'legalPhone', 'legalEmail', 'legalRepresentativePosition', 'legalRepresentativePositionGenitive',
  'legalRepresentative', 'legalRepresentativeGenitive', 'legalBasis',
] as const;

type FullRecord = Awaited<ReturnType<typeof recordsService.findById>>;

/**
 * Запись для роли «Сотрудник»: без клиента, денег и ссылки на страницу клиента — в интерфейсе их нет,
 * и в ответе сервера тоже. Суммы — нули, а не пропуски: типы на клиенте остаются прежними
 */
function forViewer(req: Request, record: FullRecord): FullRecord {
  if (hasRole(req.user, ROLES.MANAGER)) return record;
  const noPrices = <E extends { wholesalePrice: number | null; retailPrice: number | null }>(e: E): E =>
    ({ ...e, wholesalePrice: null, retailPrice: null });
  const stripped: Record<string, unknown> = {
    ...record,
    client: { ...record.client, name: '', phone: '', notes: null },
    smsLogs: [],
    publicToken: null,
    clientSourceId: null,
    clientSource: null,
    items: record.items.map(i => ({
      ...i,
      price: 0, netProfit: null, equipmentCost: null, servicemanSplit: null, salaryPercents: null,
      prepaidAmount: 0, prepaidByCard: false, prepaidCurrency: null, prepaidCurrencyAmount: null, prepaidRate: null,
      service: { ...i.service, standardPrice: 0, customPercent: null },
      equipment: i.equipment && noPrices(i.equipment),
    })),
    deal: record.deal && {
      ...record.deal,
      finalPrice: 0, priceIncreaseReason: null, isPaidByBankTransfer: false,
      splitCashAmount: null, splitCardAmount: null, currencyPayments: null,
      equipment: record.deal.equipment.map(e => ({ ...e, equipment: noPrices(e.equipment) })),
    },
  };
  for (const key of LEGAL_KEYS) stripped[key] = null;
  return stripped as FullRecord;
}

const smsSchema = z.object({ type: z.enum(['ON_CREATE', 'REMINDER', 'CAR_READY', 'REVIEW_REQUEST'], { errorMap: () => ({ message: 'Неизвестный тип SMS' }) }) });
const defectsSchema = z.object({ defects: z.string().max(10000).nullable() });
const sumHiddenSchema = z.object({ sumHidden: z.boolean() });
const readySchema = z.object({ ready: z.boolean() });
const detailsSchema = z.object({
  serviceman: z.string().trim().min(1).max(150).optional(),
  items: z.array(z.object({ id: z.string().min(1).max(100), equipmentId: z.string().min(1).max(100) })).max(200).optional(),
});
const salaryMonthSchema = z.object({
  servicemanName: z.string().trim().min(1, 'Укажите сотрудника'),
  // Расчётный месяц ЗП; null — сбросить перенос
  salaryMonth: z.object({
    year: z.number().int().min(2000).max(2100),
    month: z.number().int().min(1).max(12),
  }).nullable(),
});

export const recordsController = {
  async getByDate(req: Request, res: Response, next: NextFunction) {
    try {
      const date = String(req.query.date || new Date().toISOString().split('T')[0]);
      const records = await recordsService.findByDate(date);
      res.json({ data: records.map(r => forViewer(req, r)) });
    } catch (e) { next(e); }
  },

  async getDatesWithRecords(req: Request, res: Response, next: NextFunction) {
    try {
      const { year, month } = parse(z.object({
        year: z.coerce.number().int().min(2000).max(2100),
        month: z.coerce.number().int().min(1).max(12),
      }), req.query);
      const from = new Date(year, month - 1, 1);
      const to = new Date(year, month, 1);
      const records = await prisma.record.findMany({
        // Перенесённые из старой программы — не отмечаются в календаре расписания
        where: { scheduledAt: { gte: from, lt: to }, status: { not: 'CANCELLED' }, importKey: null },
        select: { scheduledAt: true },
      });
      const dates = [...new Set(records.map(r => {
        const d = r.scheduledAt;
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }))];
      res.json({ data: dates });
    } catch (e) { next(e); }
  },

  async getIncomplete(req: Request, res: Response, next: NextFunction) {
    try {
      const clientDate = req.query.date ? String(req.query.date) : undefined;
      const records = await recordsService.findIncomplete(clientDate);
      res.json({ data: records.map(r => forViewer(req, r)) });
    } catch (e) { next(e); }
  },

  async getClosedOnDate(req: Request, res: Response, next: NextFunction) {
    try {
      const date = String(req.query.date || new Date().toISOString().split('T')[0]);
      const records = await recordsService.findClosedOnDate(date);
      res.json({ data: records.map(r => forViewer(req, r)) });
    } catch (e) { next(e); }
  },

  /** «Открытые возможности» (BETA): что можно допродать по прошлым визитам таких же авто */
  async getOpportunities(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await opportunitiesService.forRecord(String(req.params.id)) });
    } catch (e) { next(e); }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const record = await recordsService.findById(String(req.params.id));
      res.json({ data: forViewer(req, record) });
    } catch (e) { next(e); }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const { siteLeadId, bookingProposalId, ...data } = parse(createSchema, req.body);
      // Облегчённый режим (после тревожной кнопки): все приходы — по РС
      if (await isLiteMode()) data.items = cashlessItems(data.items);
      const record = await recordsService.create(data, { siteLeadId, bookingProposalId, user: req.user! });
      res.status(201).json({ data: record });
    } catch (e) { next(e); }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { notifyReschedule, ...data } = parse(updateSchema, req.body);
      if (data.items && await isLiteMode()) data.items = cashlessItems(data.items);
      const record = await recordsService.update(String(req.params.id), data, { notifyReschedule });
      res.json({ data: record });
    } catch (e) { next(e); }
  },

  async close(req: Request, res: Response, next: NextFunction) {
    try {
      const data = parse(closeSchema, req.body);
      const lite = await isLiteMode();
      if (lite && data.changes?.items) data.changes.items = cashlessItems(data.changes.items);
      const record = await recordsService.close(String(req.params.id), lite ? cashlessClose(data) : data);
      res.json({ data: record });
    } catch (e) { next(e); }
  },

  async cancel(req: Request, res: Response, next: NextFunction) {
    try {
      const data = parse(cancelSchema, req.body ?? {});
      const record = await recordsService.cancel(String(req.params.id), await isLiteMode() ? cashlessCancel(data) : data);
      res.json({ data: record });
    } catch (e) { next(e); }
  },

  async restore(req: Request, res: Response, next: NextFunction) {
    try {
      const record = await recordsService.restore(String(req.params.id));
      res.json({ data: record });
    } catch (e) { next(e); }
  },

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      await recordsService.delete(String(req.params.id));
      res.status(204).end();
    } catch (e) { next(e); }
  },

  async sendSms(req: Request, res: Response, next: NextFunction) {
    try {
      const { type } = parse(smsSchema, req.body);
      const result = await smsService.sendForRecord(String(req.params.id), type);
      res.json({ ok: result === 'sent', result });
    } catch (e) { next(e); }
  },

  async setDefects(req: Request, res: Response, next: NextFunction) {
    try {
      const { defects } = parse(defectsSchema, req.body);
      const record = await recordsService.setDefects(String(req.params.id), defects);
      res.json({ data: forViewer(req, record) });
    } catch (e) { next(e); }
  },

  async setSumHidden(req: Request, res: Response, next: NextFunction) {
    try {
      const { sumHidden } = parse(sumHiddenSchema, req.body);
      res.json({ data: await recordsService.setSumHidden(String(req.params.id), sumHidden) });
    } catch (e) { next(e); }
  },

  async setReady(req: Request, res: Response, next: NextFunction) {
    try {
      const { ready } = parse(readySchema, req.body);
      const record = await recordsService.setReady(String(req.params.id), ready);
      res.json({ data: forViewer(req, record) });
    } catch (e) { next(e); }
  },

  async fillDetails(req: Request, res: Response, next: NextFunction) {
    try {
      res.json({ data: await recordsService.fillDetails(String(req.params.id), parse(detailsSchema, req.body)) });
    } catch (e) { next(e); }
  },

  async setSalaryMonth(req: Request, res: Response, next: NextFunction) {
    try {
      const { servicemanName, salaryMonth } = parse(salaryMonthSchema, req.body);
      const record = await recordsService.setSalaryMonth(String(req.params.id), servicemanName, salaryMonth);
      res.json({ data: record });
    } catch (e) { next(e); }
  },

  async searchCompanies(req: Request, res: Response, next: NextFunction) {
    try {
      const search = String(req.query.search || '');
      const companies = await recordsService.searchCompanies(search);
      res.json({ data: companies });
    } catch (e) { next(e); }
  },
};

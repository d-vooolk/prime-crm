import { prisma, DbClient } from '../prisma/client';
import { AppError } from '../middleware/errorHandler';
import type { AuthPayload } from '../middleware/auth.middleware';
import { ROLES } from '../utils/roles';
import { parseDay } from '../utils/date';
import { pushService, pushInBackground } from './push.service';
import { liveEvents } from '../utils/liveEvents';
import { carsService, CarRef } from './cars.service';
import { Prisma } from '@prisma/client';
import { BOT_DAY_TOLERANCE, buildDayLoads, DayLoad, fitsDay, suggestDays, sumByDay } from './booking.logic';

type ProposalRow = Awaited<ReturnType<typeof prisma.bookingProposal.findMany>>[number];

const SERVICE_SELECT = {
  id: true, name: true, standardPrice: true, estimatedTime: true, isProduct: true, hasEquipment: true, bySides: true, defaultSide: true,
  category: { select: { name: true } },
} as const;

/** Позиция предложения с ценой, согласованной с клиентом */
export interface ProposalItem {
  serviceId: string;
  price: number;
  quantity: number;
}

function proposalItems(row: ProposalRow): ProposalItem[] | null {
  return Array.isArray(row.items) ? (row.items as unknown as ProposalItem[]) : null;
}

/**
 * Для окна записи: услуги, строки работ с согласованными ценами (старые предложения — по стандартной цене),
 * машина из справочника с названиями и источник клиента по каналу (instagram → «Instagram»)
 */
async function withServices(rows: ProposalRow[]) {
  const ids = [...new Set(rows.flatMap(r => [...r.serviceIds, ...(proposalItems(r) ?? []).map(i => i.serviceId)]))];
  const [services, sources] = await Promise.all([
    ids.length ? prisma.service.findMany({ where: { id: { in: ids } }, select: SERVICE_SELECT }) : [],
    prisma.clientSource.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
  ]);
  const byId = new Map(services.map(s => [s.id, s]));
  const flat = (sid: string) => {
    const s = byId.get(sid);
    if (!s) return null;
    const { category, ...service } = s;
    return { ...service, categoryName: category.name };
  };
  return Promise.all(rows.map(async r => {
    const items = proposalItems(r) ?? r.serviceIds.map(serviceId => ({ serviceId, price: byId.get(serviceId)?.standardPrice ?? 0, quantity: 1 }));
    const carRef: CarRef | null = r.carBrandId && r.carModelId
      ? { brandId: r.carBrandId, modelId: r.carModelId, generationId: r.carGenerationId, year: r.carYear }
      : null;
    const names = carRef ? await carsService.describe(carRef) : null;
    const source = sources.find(s => s.name.toLowerCase() === r.channel.toLowerCase());
    return {
      ...r,
      services: r.serviceIds.flatMap(sid => flat(sid) ?? []),
      lines: items.flatMap(i => {
        const s = flat(i.serviceId);
        return s ? [{ ...s, price: i.price, quantity: i.quantity }] : [];
      }),
      carInfo: carRef && names ? { ...carRef, ...names } : null,
      clientSourceId: source?.id ?? null,
    };
  }));
}

async function getSettings() {
  return (await prisma.bookingSettings.findFirst()) ?? prisma.bookingSettings.create({ data: {} });
}

/** Загрузка дней с from (включительно): записи без товаров + предложения, которые ждут согласования */
async function dayLoads(from: Date, days: number): Promise<DayLoad[]> {
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
  const range = { gte: from, lt: to };
  const [settings, items, proposals] = await Promise.all([
    getSettings(),
    prisma.recordItem.findMany({
      where: {
        service: { isProduct: false },
        // Перенесённые из старой программы — только история, день они не занимают
        record: { scheduledAt: range, status: { in: ['ACTIVE', 'CLOSED'] }, importKey: null },
      },
      select: { price: true, quantity: true, record: { select: { scheduledAt: true } } },
    }),
    prisma.bookingProposal.findMany({
      where: { status: 'PENDING', scheduledAt: range },
      select: { scheduledAt: true, amount: true },
    }),
  ]);
  const byDay = sumByDay([
    ...items.map(i => ({ at: i.record.scheduledAt, amount: i.price * i.quantity })),
    ...proposals.map(p => ({ at: p.scheduledAt, amount: p.amount })),
  ]);
  return buildDayLoads(from, days, byDay, settings.dailyLimit);
}

const today = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

/**
 * Запись ИИ-ботом через согласование: бот проверяет день (checkDay), говорит клиенту дату и
 * кладёт предложение (propose) — менеджерам пуш. Администратор в «Согласовании» оформляет
 * обычную запись («Записать») или отклоняет и сам договаривается с клиентом в чате.
 */
export const bookingService = {
  getSettings,

  async updateSettings(data: { dailyLimit: number }) {
    const settings = await getSettings();
    return prisma.bookingSettings.update({ where: { id: settings.id }, data });
  },

  async dayLoads(from: string | undefined, days: number) {
    return dayLoads(from ? parseDay(from) : today(), days);
  },

  /** Для бота: поместится ли работа на сумму amount в день date, и если нет — ближайшие свободные */
  async checkDay(date: string, amount: number) {
    const day = parseDay(date);
    if (day < today()) throw new AppError('Дата уже прошла', 400);
    const loads = await dayLoads(day, 30);
    return {
      day: loads[0],
      fits: fitsDay(loads[0], amount, BOT_DAY_TOLERANCE),
      suggestions: suggestDays(loads.slice(1), amount, 3, BOT_DAY_TOLERANCE),
    };
  },

  /** Для бота: предложение записи. Сумма — по стандартным ценам услуг, если бот её не знает */
  /** items — позиции с ценами, согласованными с клиентом; carRef — машина из справочника */
  async propose(data: {
    channel: string; clientName: string; phone?: string; car?: string; scheduledAt: Date;
    serviceIds: string[]; amount?: number; summary?: string; items?: ProposalItem[]; carRef?: CarRef | null;
  }) {
    const services = data.serviceIds.length
      ? await prisma.service.findMany({ where: { id: { in: data.serviceIds } }, select: { id: true, standardPrice: true, isProduct: true } })
      : [];
    if (services.length !== new Set(data.serviceIds).size) throw new AppError('Услуга не найдена', 400);
    const amount = data.amount ?? services.filter(s => !s.isProduct).reduce((sum, s) => sum + s.standardPrice, 0);
    const proposal = await prisma.bookingProposal.create({
      data: {
        channel: data.channel,
        clientName: data.clientName,
        phone: data.phone ?? null,
        car: data.car ?? null,
        scheduledAt: data.scheduledAt,
        serviceIds: data.serviceIds,
        amount,
        summary: data.summary ?? null,
        items: data.items?.length ? (data.items as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        carBrandId: data.carRef?.brandId ?? null,
        carModelId: data.carRef?.modelId ?? null,
        carGenerationId: data.carRef?.generationId ?? null,
        carYear: data.carRef?.year ?? null,
      },
    });
    const when = proposal.scheduledAt.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    pushInBackground(() => pushService.sendToRole(ROLES.MANAGER, {
      title: 'Запись на согласование',
      body: `${data.clientName}${data.car ? `, ${data.car}` : ''} — ${when}`,
      url: '/bookings',
      tag: `booking-${proposal.id}`,
    }));
    liveEvents.publish({ type: 'booking' });
    return proposal;
  },

  /** Ждущие — все, ближайшие сверху; обработанные — последние 100 */
  async list(status: 'pending' | 'handled') {
    const rows = await prisma.bookingProposal.findMany({
      where: status === 'pending' ? { status: 'PENDING' } : { status: { not: 'PENDING' } },
      orderBy: status === 'pending' ? { scheduledAt: 'asc' } : { handledAt: 'desc' },
      take: status === 'pending' ? undefined : 100,
    });
    return withServices(rows);
  },

  async pendingCount() {
    return prisma.bookingProposal.count({ where: { status: 'PENDING' } });
  },

  async reject(id: string, reason: string | undefined, user: AuthPayload) {
    const proposal = await prisma.bookingProposal.findUnique({ where: { id } });
    if (!proposal) throw new AppError('Предложение не найдено', 404);
    if (proposal.status !== 'PENDING') throw new AppError('Предложение уже обработано', 400);
    const updated = await prisma.bookingProposal.update({
      where: { id },
      data: { status: 'REJECTED', rejectReason: reason ?? null, handledAt: new Date(), handledByName: user.name },
    });
    liveEvents.publish({ type: 'booking' });
    return (await withServices([updated]))[0];
  },

  /**
   * Закрепить предложение за записью — в транзакции создания записи. Уже обработано другим
   * менеджером — ошибка, и вторая запись (со второй SMS клиенту) не создаётся
   */
  async claim(db: DbClient, id: string, recordId: string, user: AuthPayload) {
    const { count } = await db.bookingProposal.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'RECORDED', recordId, handledAt: new Date(), handledByName: user.name },
    });
    if (count === 0) throw new AppError('Это предложение уже обработал другой сотрудник — обновите список', 409);
  },

  /** Привязка отдельным запросом — для открытых вкладок прежней версии: сейчас предложение приходит в создание записи */
  async attachRecord(id: string, recordId: string, user: AuthPayload) {
    const [proposal, record] = await Promise.all([
      prisma.bookingProposal.findUnique({ where: { id } }),
      prisma.record.findUnique({ where: { id: recordId }, select: { id: true } }),
    ]);
    if (!proposal) throw new AppError('Предложение не найдено', 404);
    if (!record) throw new AppError('Запись не найдена', 404);
    if (proposal.status === 'RECORDED' && proposal.recordId === recordId) return (await withServices([proposal]))[0];
    await bookingService.claim(prisma, id, recordId, user);
    const updated = await prisma.bookingProposal.findUniqueOrThrow({ where: { id } });
    liveEvents.publish({ type: 'booking' });
    return (await withServices([updated]))[0];
  },
};

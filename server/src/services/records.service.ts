import { Prisma } from '@prisma/client';
import { prisma, DbClient } from '../prisma/client';
import { AppError } from '../middleware/errorHandler';
import { startOfDay, endOfDay } from '../utils/date';
import { logger } from '../utils/logger';
import { currentContext } from '../utils/requestContext';
import { smsService } from './sms.service';
import { generatePublicToken } from '../utils/publicToken';
import { cashService } from './accounting/cash.service';
import { recordMediaService } from './recordMedia.service';
import { clientSourcesService } from './clientSources.service';
import { isLiteMode } from '../utils/liteMode';
import { pushService, pushInBackground } from './push.service';
import { toByn, roundMoney } from './currency.service';
import { uniqueDocumentNumber } from '../utils/documentNumber';
import { effectiveSalaryMonth, SalaryMonth } from './salaryRates';
import {
  CurrencyPart, currencyAccountingService, currencyPartsByn, parseCurrencyParts,
} from './currencyAccounting.service';
import { existingCarUpdate, isLegacyCar, LEGACY_CAR_ERROR, pickClientCar } from './recordCar.logic';
import { alignItemsPrepaid, planPrepayment, prepaidNet, reduceCard } from './prepayment.logic';
import { settleDealItems } from './dealItems.service';
import { siteLeadsService } from './siteLeads.service';
import { bookingService } from './booking.service';
import { liveEvents } from '../utils/liveEvents';
import { normalizePlate } from '../utils/plate';
import type { AuthPayload } from '../middleware/auth.middleware';

const RECORD_INCLUDE = {
  client: true,
  car: true,
  // id растут по порядку добавления: без сортировки изменённая позиция уезжала бы в конец списка
  items: { orderBy: { id: 'asc' as const }, include: { service: { include: { category: true } }, equipment: true } },
  deal: { include: { equipment: { include: { equipment: true } } } },
  smsLogs: { orderBy: { sentAt: 'asc' as const } },
  clientSource: { select: { id: true, name: true } },
  _count: { select: { media: true } },
} as const;

/** SMS отправляется в фоне: ответ не ждёт sms.by, а ошибка не роняет процесс */
function sendSmsInBackground(recordId: string, type: 'ON_CREATE' | 'RESCHEDULED') {
  smsService.sendForRecord(recordId, type).catch(err => logger.error('Не удалось отправить SMS', { recordId, type, err }));
}

/** «05.10 в 10:30» — для уведомлений; сервер работает во времени Минска (TZ в compose) */
const formatWhen = (d: Date) =>
  `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} в ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

const carInfoOf = (car: { brand: string; model: string; year: string; plateNumber?: string | null }) =>
  `${car.brand} ${car.model} ${car.year}${car.plateNumber ? ' ' + car.plateNumber : ''}`;

export interface CreateRecordDto {
  clientId: string;
  car: {
    /** Выбранная машина клиента */
    id?: string;
    brand: string;
    brandId: string;
    model: string;
    modelId: string;
    generation?: string;
    generationId?: string;
    generationName?: string;
    year: string;
    plateNumber?: string;
    mileage?: string;
  };
  scheduledAt: string;
  serviceman?: string | null;
  receptionist?: string | null;
  notes?: string | null;
  clientSourceId?: string | null;
  isLegalEntity?: boolean;
  legalCompanyName?: string | null;
  legalAddress?: string | null;
  legalActualAddress?: string | null;
  legalPostalAddress?: string | null;
  legalBankDetails?: string | null;
  legalBic?: string | null;
  legalUnp?: string | null;
  legalOkpo?: string | null;
  legalPhone?: string | null;
  legalEmail?: string | null;
  legalRepresentativePosition?: string | null;
  legalRepresentativePositionGenitive?: string | null;
  legalRepresentative?: string | null;
  legalRepresentativeGenitive?: string | null;
  legalBasis?: string | null;
  legalVin?: string | null;
  legalEndDate?: string | null;
  legalWarranty?: string | null;
  executorSignatoryName?: string | null;
  executorSignatoryNameGenitive?: string | null;
  executorSignatoryPosition?: string | null;
  executorSignatoryPositionGenitive?: string | null;
  executorSignatoryBasis?: string | null;
  items: Array<{
    serviceId: string;
    price: number;
    quantity: number;
    netProfit?: number;
    servicemanName?: string | null;
    /** Чья гарантия у гарантийной услуги; null — основного сотрудника */
    warrantyServiceman?: string | null;
    equipmentId?: string;
    servicemanSplit?: Array<{ name: string; amount: number; side?: 'LEFT' | 'RIGHT' }> | null;
    side?: 'LEFT' | 'RIGHT' | 'PAIR' | null;
    prepaidAmount?: number;
    prepaidByCard?: boolean;
    prepaidCurrency?: string | null;
    prepaidCurrencyAmount?: number | null;
    prepaidRate?: number | null;
  }>;
}

type PrepaidInput = {
  prepaidAmount?: number;
  prepaidByCard?: boolean;
  prepaidCurrency?: string | null;
  prepaidCurrencyAmount?: number | null;
  prepaidRate?: number | null;
};

/**
 * Поля предоплаты позиции. Предоплата в валюте хранится исходной суммой и курсом,
 * а prepaidAmount — её эквивалент в BYN, пересчитанный здесь, чтобы не зависеть от округления на клиенте
 */
function prepaidFields(item: PrepaidInput) {
  if (item.prepaidCurrency && item.prepaidCurrencyAmount) {
    const [part] = parseCurrencyParts([
      { currency: item.prepaidCurrency, amount: item.prepaidCurrencyAmount, rate: item.prepaidRate },
    ]);
    return {
      prepaidAmount: toByn(part.amount, part.rate),
      prepaidByCard: false,
      prepaidCurrency: part.currency,
      prepaidCurrencyAmount: part.amount,
      prepaidRate: part.rate,
    };
  }
  return {
    prepaidAmount: item.prepaidAmount || 0,
    prepaidByCard: item.prepaidByCard || false,
    prepaidCurrency: null,
    prepaidCurrencyAmount: null,
    prepaidRate: null,
  };
}

const PREPAYMENT_SELECT = {
  id: true, type: true, amount: true, date: true, currency: true, currencyAmount: true, currencyRate: true, linkedIncomeId: true,
} as const;

/** Операции кассы по предоплате записи: приходы, возвраты и отчисления валюты в капитал */
const prepaymentRows = (db: DbClient, recordId: string) =>
  db.cashTransaction.findMany({ where: { recordId, isPrepayment: true }, select: PREPAYMENT_SELECT });

/** Предоплата позиций — не больше той, что осталась в кассе (после возврата при отмене) */
async function alignPrepaid(
  db: DbClient,
  items: Array<{ id: string; prepaidAmount: number; prepaidByCard: boolean; prepaidCurrency: string | null }>,
  net: { cash: number; card: number },
) {
  for (const { id, prepaidAmount } of alignItemsPrepaid(items, net)) {
    await db.recordItem.update({ where: { id }, data: { prepaidAmount } });
  }
}

/** Машина клиента для записи: найти среди таких же (по номеру) или завести */
async function resolveCar(db: DbClient, clientId: string, car: CreateRecordDto['car']) {
  if (isLegacyCar(car)) throw new AppError(LEGACY_CAR_ERROR, 400);
  const same = await db.car.findMany({
    where: { clientId, brandId: car.brandId, modelId: car.modelId, year: car.year },
    orderBy: { id: 'desc' },
  });
  const found = pickClientCar(same, car);
  if (!found) {
    return db.car.create({
      data: {
        clientId,
        brand: car.brand,
        brandId: car.brandId,
        model: car.model,
        modelId: car.modelId,
        generation: car.generation,
        generationId: car.generationId != null ? String(car.generationId) : undefined,
        generationName: car.generationName,
        year: car.year,
        plateNumber: car.plateNumber,
        mileage: car.mileage,
      },
    });
  }
  const data = existingCarUpdate(car);
  return Object.keys(data).length > 0 ? db.car.update({ where: { id: found.id }, data }) : found;
}

/** Из чего оформлена запись: заявка с сайта или предложение ИИ-бота закрепляются за ней */
export interface RecordOrigin {
  siteLeadId?: string;
  bookingProposalId?: string;
  user: AuthPayload;
}

const minuteOf = (d: Date) => Math.floor(d.getTime() / 60000);

export interface CloseDealDto {
  finalPrice: number;
  defects?: string;
  recommendations?: string;
  warranty?: string;
  isPaidByBankTransfer?: boolean;
  splitCashAmount?: number;
  splitCardAmount?: number;
  /** Часть остатка, оплаченная валютой: [{ currency, amount, rate }] */
  currencyPayments?: unknown;
  /** Правки записи из окна сделки: сохраняются вместе с закрытием, одной транзакцией */
  changes?: Partial<CreateRecordDto>;
  /** Позиции, с которых начали: услуги за это время поменял другой сотрудник — 409 */
  itemIds?: string[];
}

/**
 * Запись, перенесённая из старой программы, — только история: у неё нет сделки и кассы,
 * поэтому правка, закрытие и отмена пересчитали бы то, чего нет. Удалить её можно.
 */
function assertNotImported(record: { importKey: string | null }) {
  if (record.importKey) throw new AppError('Запись перенесена из старой программы и не изменяется', 400);
}

type FullRecord = Awaited<ReturnType<typeof recordsService.findById>>;

/** Активную запись переносят на другое время */
const isRescheduled = (record: FullRecord, data: Partial<CreateRecordDto>) => !!data.scheduledAt
  && record.status === 'ACTIVE' && minuteOf(new Date(data.scheduledAt)) !== minuteOf(record.scheduledAt);

/** Поля самой записи (без машины и позиций) из присланных правок */
async function recordFieldsOf(record: FullRecord, data: Partial<CreateRecordDto>) {
  const updateData: Record<string, unknown> = {};
  if (data.scheduledAt) updateData.scheduledAt = new Date(data.scheduledAt);
  if (isRescheduled(record, data)) updateData.scheduledChangedAt = new Date();
  if (data.serviceman !== undefined) updateData.serviceman = data.serviceman || null;
  if (data.receptionist !== undefined) updateData.receptionist = data.receptionist || null;
  if (data.notes !== undefined) updateData.notes = data.notes;
  if (data.clientSourceId !== undefined) {
    if (data.clientSourceId) await clientSourcesService.assertExists(data.clientSourceId);
    updateData.clientSourceId = data.clientSourceId;
  }

  // Legal entity fields
  if (data.isLegalEntity !== undefined) updateData.isLegalEntity = data.isLegalEntity;
  const legalFields = [
    'legalCompanyName', 'legalAddress', 'legalActualAddress', 'legalPostalAddress',
    'legalBankDetails', 'legalBic', 'legalUnp', 'legalOkpo', 'legalPhone', 'legalEmail',
    'legalRepresentativePosition', 'legalRepresentativePositionGenitive',
    'legalRepresentative', 'legalRepresentativeGenitive', 'legalBasis', 'legalVin', 'legalEndDate', 'legalWarranty',
    'executorSignatoryName', 'executorSignatoryNameGenitive',
    'executorSignatoryPosition', 'executorSignatoryPositionGenitive', 'executorSignatoryBasis',
  ] as const;
  for (const field of legalFields) {
    if (field in data) updateData[field] = (data as Record<string, unknown>)[field] ?? null;
  }
  return updateData;
}

/** Сохранить правки записи: поля, машину, позиции и предоплату. Итоги закрытой сделки считает вызывающий */
async function saveChanges(
  tx: DbClient, record: FullRecord, data: Partial<CreateRecordDto>, updateData: Record<string, unknown>,
) {
  const { id } = record;
  if (data.car) {
    const car = data.car;
    const existingCar = record.car;
    const sameModel = car.brandId === existingCar.brandId && car.modelId === existingCar.modelId && car.year === existingCar.year;
    const plate = normalizePlate(car.plateNumber ?? '');
    const oldPlate = normalizePlate(existingCar.plateNumber ?? '');
    // Другой номер у машины с другими визитами — это другая такая же машина, а не исправление
    // номера: иначе он сменился бы и в старых записях. Визит один — номер просто исправляется
    // В окне записи выбрали другую машину клиента (автопарк: та же модель и год) — это не правка номера
    const pickedAnother = !!car.id && car.id !== existingCar.id;
    const anotherCar = !sameModel || pickedAnother || (!!plate && !!oldPlate && plate !== oldPlate
      && (await tx.record.count({ where: { carId: existingCar.id, id: { not: id } } })) > 0);
    if (anotherCar) {
      updateData.carId = (await resolveCar(tx, record.clientId, car)).id;
    } else {
      const carUp = existingCarUpdate(car, { clearEmpty: true });
      if (Object.keys(carUp).length > 0) {
        await tx.car.update({ where: { id: existingCar.id }, data: carUp });
      }
    }
  }

  if (data.items) {
    // Позиции пересоздаются целиком, а модалка редактирования записи не передаёт
    // назначения сотрудников (они задаются только при закрытии сделки). Если их не
    // перенести со старых позиций, закрытая работа исчезнет из зарплаты сотрудника.
    const unmatchedOld = [...record.items];
    const takeOldItem = (serviceId: string) => {
      const idx = unmatchedOld.findIndex(i => i.serviceId === serviceId);
      return idx === -1 ? undefined : unmatchedOld.splice(idx, 1)[0];
    };

    const itemsCreate = data.items.map((item) => {
      // Назначение считается заданным, если пришло хотя бы одно из двух полей
      const hasAssignment = item.servicemanName !== undefined || item.servicemanSplit !== undefined;
      const old = hasAssignment && item.warrantyServiceman !== undefined ? undefined : takeOldItem(item.serviceId);
      const servicemanName = hasAssignment ? item.servicemanName : (old?.servicemanName ?? undefined);
      const servicemanSplit = hasAssignment
        ? item.servicemanSplit
        : ((old?.servicemanSplit as Array<{ name: string; amount: number }> | null) ?? undefined);

      return {
        serviceId: item.serviceId,
        price: item.price,
        quantity: item.quantity,
        netProfit: item.netProfit,
        servicemanName: servicemanSplit?.length ? null : (servicemanName || null),
        warrantyServiceman: (item.warrantyServiceman !== undefined ? item.warrantyServiceman : old?.warrantyServiceman) || null,
        servicemanSplit: servicemanSplit?.length
          ? (servicemanSplit as Prisma.InputJsonValue)
          : undefined,
        side: item.side ?? null,
        equipmentId: item.equipmentId,
        ...prepaidFields(item),
      };
    });

    await tx.recordItem.deleteMany({ where: { recordId: id } });
    await tx.record.update({ where: { id }, data: { ...updateData, items: { create: itemsCreate } } });
  } else if (Object.keys(updateData).length > 0) {
    await tx.record.update({ where: { id }, data: updateData });
  }

  if (record.status === 'ACTIVE' && data.items) {
    await recordsService.syncPrepaymentTransactions(
      tx, id, record.client.name, record.client.phone, carInfoOf(record.car), data.items,
    );
  }
}

/** Другие позиции, чем те, с которых начали: их пересохранил кто-то ещё */
const itemsChanged = (record: Pick<FullRecord, 'items'>, itemIds: string[]) =>
  record.items.length !== itemIds.length || record.items.some(i => !itemIds.includes(i.id));

export const recordsService = {
  async findByDate(date: string) {
    const d = new Date(date);
    const dayStart = startOfDay(d);
    const dayEnd = endOfDay(d);

    // Сравниваем строки дат чтобы избежать проблем с часовыми поясами
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const isFuture = date > todayStr;

    if (!isFuture) {
      // Прошедшие дни и сегодня: закрытые в этот день + незакрытые записанные на этот день
      return prisma.record.findMany({
        where: {
          OR: [
            { status: 'CLOSED', deal: { closedAt: { gte: dayStart, lte: dayEnd } } },
            { scheduledAt: { gte: dayStart, lte: dayEnd }, status: { not: 'CLOSED' } },
          ],
        },
        include: RECORD_INCLUDE,
        orderBy: { scheduledAt: 'asc' },
      });
    }

    // Будущие даты: по дате записи
    return prisma.record.findMany({
      where: { scheduledAt: { gte: dayStart, lte: dayEnd } },
      include: RECORD_INCLUDE,
      orderBy: { scheduledAt: 'asc' },
    });
  },

  async findIncomplete(clientDate?: string) {
    const today = clientDate ? new Date(clientDate) : startOfDay(new Date());
    return prisma.record.findMany({
      where: { scheduledAt: { lt: today }, status: 'ACTIVE' },
      include: RECORD_INCLUDE,
      orderBy: { scheduledAt: 'desc' },
    });
  },

  async findClosedOnDate(date: string) {
    const d = new Date(date);
    const dayStart = startOfDay(d);
    const dayEnd = endOfDay(d);
    return prisma.record.findMany({
      where: {
        status: 'CLOSED',
        deal: { closedAt: { gte: dayStart, lte: dayEnd } },
        NOT: { scheduledAt: { gte: dayStart, lte: dayEnd } },
      },
      include: RECORD_INCLUDE,
      orderBy: { scheduledAt: 'asc' },
    });
  },

  async findById(id: string) {
    const record = await prisma.record.findUnique({ where: { id }, include: RECORD_INCLUDE });
    if (!record) throw new AppError('Запись не найдена', 404);
    return record;
  },

  async create(data: CreateRecordDto, origin?: RecordOrigin) {
    const {
      clientId, car, scheduledAt, serviceman, receptionist, notes, items, clientSourceId,
      isLegalEntity, legalCompanyName, legalAddress, legalActualAddress, legalPostalAddress,
      legalBankDetails, legalBic, legalUnp, legalOkpo, legalPhone, legalEmail,
      legalRepresentativePosition, legalRepresentativePositionGenitive,
      legalRepresentative, legalRepresentativeGenitive,
      legalBasis, legalVin, legalEndDate, legalWarranty,
      executorSignatoryName, executorSignatoryNameGenitive,
      executorSignatoryPosition, executorSignatoryPositionGenitive, executorSignatoryBasis,
    } = data;

    if (clientSourceId) await clientSourcesService.assertExists(clientSourceId);

    const newRecord = await prisma.$transaction(async (tx) => {
      // Номер заявки/акта — случайный и неповторяющийся
      let settings = await tx.companySettings.findFirst();
      if (!settings) {
        settings = await tx.companySettings.create({ data: { name: 'Компания' } });
      }
      const documentNumber = await uniqueDocumentNumber(
        settings.documentPrefix || 'ПА',
        async n => (await tx.record.count({ where: { documentNumber: n } })) > 0,
      );

      const carRecord = await resolveCar(tx, clientId, car);

      const created = await tx.record.create({
        data: {
          clientId,
          carId: carRecord.id,
          scheduledAt: new Date(scheduledAt),
          serviceman: serviceman || null,
          receptionist: receptionist || null,
          notes,
          clientSourceId: clientSourceId ?? null,
          documentNumber,
          publicToken: generatePublicToken(),
          isLegalEntity: isLegalEntity ?? false,
          legalCompanyName, legalAddress, legalActualAddress, legalPostalAddress,
          legalBankDetails, legalBic, legalUnp, legalOkpo, legalPhone, legalEmail,
          legalRepresentativePosition, legalRepresentativePositionGenitive,
          legalRepresentative, legalRepresentativeGenitive,
          legalBasis, legalVin, legalEndDate, legalWarranty,
          executorSignatoryName, executorSignatoryNameGenitive,
          executorSignatoryPosition, executorSignatoryPositionGenitive, executorSignatoryBasis,
          items: {
            create: items.map((item) => ({
              serviceId: item.serviceId,
              price: item.price,
              quantity: item.quantity,
              netProfit: item.netProfit,
              servicemanName: item.servicemanSplit?.length ? null : item.servicemanName,
              warrantyServiceman: item.warrantyServiceman ?? null,
              servicemanSplit: item.servicemanSplit?.length
                ? (item.servicemanSplit as Prisma.InputJsonValue)
                : undefined,
              side: item.side ?? null,
              equipmentId: item.equipmentId,
              ...prepaidFields(item),
            })),
          },
        },
        include: RECORD_INCLUDE,
      });
      // Предоплата — в той же транзакции: запись без прихода в кассе (или наоборот) не останется
      await recordsService.syncPrepaymentTransactions(
        tx, created.id, created.client.name, created.client.phone, carInfoOf(created.car), items,
      );
      if (origin?.siteLeadId) await siteLeadsService.claim(tx, origin.siteLeadId, created.id, origin.user);
      if (origin?.bookingProposalId) await bookingService.claim(tx, origin.bookingProposalId, created.id, origin.user);
      return created;
    });

    sendSmsInBackground(newRecord.id, 'ON_CREATE');
    if (origin?.bookingProposalId) liveEvents.publish({ type: 'booking' });
    if (origin?.siteLeadId) {
      siteLeadsService.copyPhotos(origin.siteLeadId, newRecord.id, origin.user)
        .catch(err => logger.error('Не удалось перенести фото заявки', { recordId: newRecord.id, err }));
    }
    // Пуш менеджерам, директорам, создателю и мастеру записи (кроме автора): когда, какая машина и кто мастер
    const authorId = currentContext()?.userId;
    pushInBackground(() => pushService.sendNewRecord(newRecord.serviceman, authorId, {
      title: 'Новая запись',
      body: `${formatWhen(newRecord.scheduledAt)} · ${carInfoOf(newRecord.car)}${newRecord.serviceman ? ` · ${newRecord.serviceman}` : ''}`,
      url: `/schedule?record=${newRecord.id}`,
      tag: `record-${newRecord.id}`,
    }));
    return newRecord;
  },

  async update(id: string, data: Partial<CreateRecordDto>, opts: { notifyReschedule?: boolean } = {}) {
    const record = await recordsService.findById(id);
    assertNotImported(record);
    const updateData = await recordFieldsOf(record, data);

    // Машина, позиции, предоплата и пересчёт закрытой сделки — одной транзакцией
    await prisma.$transaction(async (tx) => {
      await saveChanges(tx, record, data, updateData);

      if (record.status === 'CLOSED' && data.items) {
        await settleDealItems(tx, id, record.items);

        const newFinalPrice = data.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
        // Разбивка нал/карта остаётся, пока сумма сделки та же (правили, например, только сотрудников
        // или примечание). Сумма изменилась — прежняя разбивка не сходится, остаток идёт одним приходом
        const keepSplit = record.deal != null && Math.abs(newFinalPrice - record.deal.finalPrice) < 0.01;
        await tx.deal.update({
          where: { recordId: id },
          data: { finalPrice: newFinalPrice, ...(!keepSplit && { splitCashAmount: null, splitCardAmount: null }) },
        });

        // Пересчитываем только закрывающие транзакции (не предоплату). Валюта остаётся как была принята
        await recordsService.syncClosingTransactions(tx, record, {
          finalPrice: newFinalPrice,
          isPaidByBankTransfer: record.deal?.isPaidByBankTransfer ?? false,
          splitCashAmount: keepSplit ? record.deal?.splitCashAmount ?? undefined : undefined,
          splitCardAmount: keepSplit ? record.deal?.splitCardAmount ?? undefined : undefined,
          currencyParts: parseCurrencyParts(record.deal?.currencyPayments),
          date: record.deal?.closedAt ?? new Date(),
        });
      }
    });

    const upcoming = data.scheduledAt && new Date(data.scheduledAt).getTime() > Date.now();
    if (opts.notifyReschedule && upcoming && isRescheduled(record, data)) sendSmsInBackground(id, 'RESCHEDULED');
    return recordsService.findById(id);
  },

  async close(id: string, data: CloseDealDto) {
    const record = await recordsService.findById(id);
    assertNotImported(record);
    if (record.status === 'CANCELLED') throw new AppError('Запись отменена — сначала восстановите её', 400);

    const { finalPrice, defects, recommendations, warranty, isPaidByBankTransfer = false, splitCashAmount, splitCardAmount } = data;
    const isSplit = splitCashAmount != null && splitCardAmount != null;
    const currencyParts = parseCurrencyParts(data.currencyPayments);
    const currencyPayments = currencyParts.length ? (currencyParts as unknown as Prisma.InputJsonValue) : Prisma.DbNull;

    if (data.itemIds && itemsChanged(record, data.itemIds)) {
      throw new AppError('Услуги записи изменил другой сотрудник — откройте сделку заново', 409);
    }
    const changes = data.changes ?? {};
    const updateData = await recordFieldsOf(record, changes);
    // Правки из окна сделки и сама сделка — одной транзакцией; сумма сделки — сумма её позиций
    const applyChanges = async (tx: DbClient) => {
      await saveChanges(tx, record, changes, updateData);
      const current = await tx.record.findUniqueOrThrow({ where: { id }, include: RECORD_INCLUDE });
      const total = current.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
      if (Math.abs(total - finalPrice) >= 0.01) {
        throw new AppError('Сумма сделки не сходится с услугами записи — откройте сделку заново', 409);
      }
      return current;
    };

    if (record.status === 'CLOSED') {
      await prisma.$transaction(async (tx) => {
        const current = await applyChanges(tx);
        if (changes.items) await settleDealItems(tx, id, record.items);
        if (defects !== undefined) await tx.record.update({ where: { id }, data: { defects: defects.trim() || null } });
        await tx.deal.update({
          where: { recordId: id },
          // Форма закрытия присылает всё состояние: пустые поля очищаем, а не оставляем прежними
          data: { finalPrice, recommendations: recommendations || null, warranty: warranty || null, isPaidByBankTransfer, splitCashAmount: isSplit ? splitCashAmount : null, splitCardAmount: isSplit ? splitCardAmount : null, currencyPayments },
        });
        // Пересоздаём только закрывающие транзакции, предоплату не трогаем. Дата — день закрытия, а не правки
        await recordsService.syncClosingTransactions(tx, current, {
          finalPrice,
          isPaidByBankTransfer,
          splitCashAmount: isSplit ? splitCashAmount : undefined,
          splitCardAmount: isSplit ? splitCardAmount : undefined,
          currencyParts,
          date: record.deal?.closedAt ?? new Date(),
        });
      });
      return recordsService.findById(id);
    }

    const lite = await isLiteMode();
    // Прибыль позиций, сделка, статус и приходы в кассе — одной транзакцией:
    // сбой посередине не оставит закрытую запись без денег в кассе
    await prisma.$transaction(async (tx) => {
      const current = await applyChanges(tx);

      // Источник клиента нужен для статистики каналов привлечения: без него сделку не закрыть.
      // В облегчённом режиме источников нет
      if (!current.clientSourceId && !lite) throw new AppError('Укажите источник клиента', 400);

      // Для услуг с оборудованием оборудование должно быть выбрано
      const missingEquipment = current.items.filter(item => item.service.hasEquipment && !item.equipmentId);
      if (missingEquipment.length > 0) {
        const names = missingEquipment.map(i => i.service.name).join(', ');
        throw new AppError(`Укажите оборудование для услуг: ${names}`, 400);
      }

      // У услуг «по сторонам» сторона обязательна — она пишется в акте
      const missingSide = current.items.filter(item => item.service.bySides && !item.side);
      if (missingSide.length > 0) {
        const names = missingSide.map(i => i.service.name).join(', ');
        throw new AppError(`Укажите сторону (лево / право / пара) для услуг: ${names}`, 400);
      }

      await tx.deal.create({
        data: {
          recordId: id,
          finalPrice,
          recommendations,
          warranty,
          isPaidByBankTransfer,
          splitCashAmount: isSplit ? splitCashAmount : null,
          splitCardAmount: isSplit ? splitCardAmount : null,
          currencyPayments,
        },
      });
      await settleDealItems(tx, id);
      // Недостатки хранятся в записи: их могли дописать в карточке ещё до закрытия
      await tx.record.update({
        where: { id },
        data: { status: 'CLOSED', ...(defects !== undefined && { defects: defects.trim() || null }) },
      });
      await recordsService.syncClosingTransactions(tx, current, {
        finalPrice,
        isPaidByBankTransfer,
        splitCashAmount: isSplit ? splitCashAmount : undefined,
        splitCardAmount: isSplit ? splitCardAmount : undefined,
        currencyParts,
        date: new Date(),
      });
    });

    // Запрос отзыва уходит через 15 минут — smsService.runReviewRequestCheck (раз в минуту, index.ts)
    const closed = await recordsService.findById(id);
    // Сотрудникам — сколько они заработали на сделке (только при первом закрытии). В облегчённом режиме ЗП нет
    const authorId = currentContext()?.userId;
    if (!lite) pushInBackground(() => pushService.sendDealPayments(closed.items, authorId, amount => ({
      title: 'Сделка закрыта',
      body: `${carInfoOf(closed.car)} · ваш заработок ${amount.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} р.`,
      url: '/accounting?tab=salary',
      tag: `deal-${id}`,
    })));
    return closed;
  },

  /** Обнаруженные недостатки — правит любая роль, в том числе в закрытой записи (попадают в акт) */
  async setDefects(id: string, defects: string | null) {
    await recordsService.findById(id);
    await prisma.record.update({ where: { id }, data: { defects: defects?.trim() || null } });
    return recordsService.findById(id);
  },

  /** «Скрыть сумму»: запись не входит в суммы столбцов расписания (клиенты, которые ждут месяцами) */
  async setSumHidden(id: string, sumHidden: boolean) {
    assertNotImported(await recordsService.findById(id));
    await prisma.record.update({ where: { id }, data: { sumHidden } });
    return recordsService.findById(id);
  },

  /** «Готов к выдаче»: авто сделано, ждём клиента. Только у активной записи */
  async setReady(id: string, ready: boolean) {
    assertNotImported(await recordsService.findById(id));
    const { count } = await prisma.record.updateMany({
      where: { id, status: 'ACTIVE' },
      data: { readyAt: ready ? new Date() : null },
    });
    if (count === 0) throw new AppError('Запись уже закрыта или отменена — обновите страницу', 409);
    return recordsService.findById(id);
  },

  /**
   * Дозаполнить активную запись прямо в карточке: основной сотрудник и модули услуг. Только пустое —
   * уже заполненное меняют в окне записи («Редактировать»)
   */
  async fillDetails(id: string, data: { serviceman?: string; items?: Array<{ id: string; equipmentId: string }> }) {
    const record = await recordsService.findById(id);
    assertNotImported(record);
    if (record.status !== 'ACTIVE') throw new AppError('Запись уже закрыта или отменена — обновите страницу', 409);
    const { serviceman, items = [] } = data;
    if (serviceman && !await prisma.serviceman.findUnique({ where: { name: serviceman }, select: { id: true } })) {
      throw new AppError('Сотрудник не найден', 404);
    }
    const equipmentIds = [...new Set(items.map(i => i.equipmentId))];
    if (await prisma.equipment.count({ where: { id: { in: equipmentIds } } }) !== equipmentIds.length) {
      throw new AppError('Модуль не найден — обновите страницу', 404);
    }

    await prisma.$transaction(async (tx) => {
      // Условие «ещё пусто» — в самом запросе: второй сотрудник не перезапишет выбранное первым
      const taken = new AppError('Поле уже заполнил другой сотрудник — обновите страницу', 409);
      if (serviceman) {
        const { count } = await tx.record.updateMany({
          where: { id, status: 'ACTIVE', OR: [{ serviceman: null }, { serviceman: '' }] }, data: { serviceman },
        });
        if (count === 0) throw taken;
      }
      for (const item of items) {
        const { count } = await tx.recordItem.updateMany({
          where: { id: item.id, recordId: id, equipmentId: null, service: { hasEquipment: true }, record: { status: 'ACTIVE' } },
          data: { equipmentId: item.equipmentId },
        });
        if (count === 0) throw taken;
      }
    });
    return recordsService.findById(id);
  },

  /**
   * Перенос работ сотрудника в сделке в расчёт ЗП другого месяца (null — сбросить перенос).
   * Только его доля: расчёт остальных участников сделки не меняется.
   * Перенос в месяц закрытия сделки — то же, что сброс
   */
  async setSalaryMonth(id: string, servicemanName: string, target: SalaryMonth | null) {
    const record = await recordsService.findById(id);
    if (!record.deal) throw new AppError('Запись не закрыта', 400);
    const dealId = record.deal.id;
    const natural = effectiveSalaryMonth(record.deal.closedAt);
    if (target && (target.year !== natural.year || target.month !== natural.month)) {
      const serviceman = await prisma.serviceman.findUnique({ where: { name: servicemanName }, select: { id: true } });
      if (!serviceman) throw new AppError('Сотрудник не найден', 404);
      await prisma.dealSalaryTransfer.upsert({
        where: { dealId_servicemanName: { dealId, servicemanName } },
        create: { dealId, servicemanName, ...target },
        update: target,
      });
    } else {
      await prisma.dealSalaryTransfer.deleteMany({ where: { dealId, servicemanName } });
    }
    return recordsService.findById(id);
  },

  async cancel(id: string, data?: { retainedCashAmount?: number; retainedCardAmount?: number }) {
    const record = await recordsService.findById(id);
    assertNotImported(record);

    if (record.status !== 'ACTIVE') throw new AppError('Отменить можно только активную запись', 400);

    // Возврат, предоплата позиций и смена статуса — одной транзакцией
    return prisma.$transaction(async (tx) => {
      // Статус — первым: одновременная вторая отмена дождётся этой и второй возврат не создаст
      const { count } = await tx.record.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'CANCELLED', readyAt: null } });
      if (count === 0) throw new AppError('Запись уже отменена или закрыта — обновите страницу', 409);

      // Только рубли: валютная предоплата уже в капитале и при отмене остаётся как есть
      // (вернуть её можно выдачей из капитала)
      const rows = await prepaymentRows(tx, id);
      const net = prepaidNet(rows);
      const cash = Math.min(data?.retainedCashAmount ?? net.cash, net.cash);
      const card = Math.min(data?.retainedCardAmount ?? net.card, net.card);

      // Наличные отдали из кассы сегодня — расход; приход остаётся в том дне, когда предоплату взяли
      const refund = roundMoney(net.cash - cash);
      if (refund > 0) {
        await tx.cashTransaction.create({
          data: {
            type: 'EXPENSE',
            amount: refund,
            date: new Date(),
            recordId: id,
            isPrepayment: true,
            clientName: record.client.name,
            clientPhone: record.client.phone,
            carInfo: carInfoOf(record.car),
            description: 'Возврат предоплаты при отмене записи',
          },
        });
      }
      // Расход в кассе — всегда наличные, поэтому возврат безнала уменьшает сам приход по РС
      const { deleteIds, reduce } = reduceCard(rows, roundMoney(net.card - card));
      if (deleteIds.length) await tx.cashTransaction.deleteMany({ where: { id: { in: deleteIds } } });
      for (const { id: txId, amount } of reduce) await tx.cashTransaction.update({ where: { id: txId }, data: { amount } });

      await alignPrepaid(tx, record.items, { cash, card });
      return tx.record.findUniqueOrThrow({ where: { id }, include: RECORD_INCLUDE });
    });
  },

  async restore(id: string) {
    const record = await recordsService.findById(id);
    if (record.status !== 'CANCELLED') throw new AppError('Запись не была отменена', 400);
    return prisma.$transaction(async (tx) => {
      // У записей, отменённых раньше, в позициях могла остаться уже возвращённая предоплата
      await alignPrepaid(tx, record.items, prepaidNet(await prepaymentRows(tx, id)));
      return tx.record.update({ where: { id }, data: { status: 'ACTIVE' }, include: RECORD_INCLUDE });
    });
  },

  async delete(id: string) {
    await recordsService.findById(id);
    // Файлы фото/видео удаляем с диска до удаления строк (строки удалятся каскадом)
    await recordMediaService.removeFilesOfRecord(id);
    await prisma.$transaction([
      prisma.cashTransaction.deleteMany({ where: { recordId: id } }),
      prisma.deal.deleteMany({ where: { recordId: id } }),
      prisma.record.delete({ where: { id } }),
    ]);
  },

  async searchCompanies(search: string) {
    const records = await prisma.record.findMany({
      where: {
        isLegalEntity: true,
        legalCompanyName: search
          ? { contains: search, mode: 'insensitive' }
          : { not: null },
      },
      select: {
        legalCompanyName: true,
        legalAddress: true,
        legalActualAddress: true,
        legalPostalAddress: true,
        legalBankDetails: true,
        legalBic: true,
        legalUnp: true,
        legalOkpo: true,
        legalPhone: true,
        legalEmail: true,
        legalRepresentativePosition: true,
        legalRepresentativePositionGenitive: true,
        legalRepresentative: true,
        legalRepresentativeGenitive: true,
        legalBasis: true,
        executorSignatoryName: true,
        executorSignatoryNameGenitive: true,
        executorSignatoryPosition: true,
        executorSignatoryPositionGenitive: true,
        executorSignatoryBasis: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const seen = new Set<string>();
    return records.filter(r => {
      if (!r.legalCompanyName) return false;
      const key = r.legalCompanyName.toLowerCase().trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 10);
  },

  /**
   * Закрывающие транзакции сделки: всё, что осталось после предоплаты. Сначала валюта
   * (приход по курсу + отчисление в капитал), остаток — рублями нал/карта/РС. Если валюты дали
   * больше остатка, разница — расход «Сдача клиенту». Прежние закрывающие транзакции удаляются
   * (отчисления в капитал — каскадом вместе с валютными приходами).
   */
  async syncClosingTransactions(
    db: DbClient,
    record: { id: string; client: { name: string; phone: string }; car: { brand: string; model: string; year: string; plateNumber?: string | null } },
    data: {
      finalPrice: number;
      isPaidByBankTransfer: boolean;
      splitCashAmount?: number;
      splitCardAmount?: number;
      currencyParts: CurrencyPart[];
      date: Date;
    },
  ) {
    const { id } = record;
    await db.cashTransaction.deleteMany({ where: { recordId: id, isPrepayment: false } });

    const prepaid = prepaidNet(await prepaymentRows(db, id)).total;
    const remaining = Math.max(0, roundMoney(data.finalPrice - prepaid));
    const base = {
      recordId: id,
      clientName: record.client.name,
      clientPhone: record.client.phone,
      carInfo: carInfoOf(record.car),
    };

    for (const part of data.currencyParts) {
      await currencyAccountingService.createCurrencyIncome(db, {
        ...base,
        part,
        date: data.date,
        description: 'Оплата в валюте',
      });
    }

    const rest = roundMoney(remaining - currencyPartsByn(data.currencyParts));
    if (rest > 0) {
      // Разбивка нал/карта считается на клиенте от остатка после валюты — если не сходится, не используем
      const hasSplit = data.splitCashAmount != null && data.splitCardAmount != null
        && Math.abs(data.splitCashAmount + data.splitCardAmount - rest) < 0.01;
      await cashService.createIncomeFromDeal({
        ...base,
        amount: rest,
        isPaidByBankTransfer: data.isPaidByBankTransfer,
        splitCashAmount: hasSplit ? data.splitCashAmount : undefined,
        splitCardAmount: hasSplit ? data.splitCardAmount : undefined,
        closedAt: data.date,
      }, db);
    } else if (rest < 0) {
      await db.cashTransaction.create({
        data: { ...base, type: 'EXPENSE', date: data.date, amount: -rest, description: 'Сдача клиенту в BYN после оплаты валютой' },
      });
    }
  },

  /**
   * Предоплата позиций → приходы в кассе. Меняется только разница (planPrepayment): уже проведённый
   * приход остаётся в своём дне, сколько бы раз запись ни правили и когда бы ни закрыли.
   */
  async syncPrepaymentTransactions(
    db: DbClient,
    recordId: string,
    clientName: string,
    clientPhone: string,
    carInfo: string,
    items: Array<{ serviceId: string } & PrepaidInput>,
  ) {
    const prepaidItems = items
      .map(i => ({ serviceId: i.serviceId, ...prepaidFields(i) }))
      .filter(i => i.prepaidAmount > 0);
    const rubleItems = prepaidItems.filter(i => !i.prepaidCurrency);

    const plan = planPrepayment(await prepaymentRows(db, recordId), {
      cash: rubleItems.filter(i => !i.prepaidByCard).reduce((s, i) => s + i.prepaidAmount, 0),
      card: rubleItems.filter(i => i.prepaidByCard).reduce((s, i) => s + i.prepaidAmount, 0),
      currency: prepaidItems.flatMap(i => (i.prepaidCurrency && i.prepaidCurrencyAmount && i.prepaidRate
        ? [{ currency: i.prepaidCurrency, amount: i.prepaidCurrencyAmount, rate: i.prepaidRate }]
        : [])),
    }, new Date());

    // Отчисления в капитал за валютную предоплату удаляются каскадом вместе с приходами
    if (plan.deleteIds.length) await db.cashTransaction.deleteMany({ where: { id: { in: plan.deleteIds } } });
    for (const { id, amount } of plan.reduce) await db.cashTransaction.update({ where: { id }, data: { amount } });
    if (plan.createRuble.length === 0 && plan.createCurrency.length === 0) return;

    const services = await db.service.findMany({
      where: { id: { in: prepaidItems.map(i => i.serviceId) } },
      select: { id: true, name: true },
    });
    const serviceNames = prepaidItems
      .map(i => services.find(s => s.id === i.serviceId)?.name || '')
      .filter(Boolean)
      .join(', ');
    const base = { recordId, clientName, clientPhone, carInfo, isPrepayment: true, description: `Предоплата: ${serviceNames}` };

    for (const row of plan.createRuble) await db.cashTransaction.create({ data: { ...base, ...row } });
    // Каждая валютная предоплата — свой приход по своему курсу
    for (const row of plan.createCurrency) await currencyAccountingService.createCurrencyIncome(db, { ...base, ...row });
  },
};

import Anthropic from '@anthropic-ai/sdk';
import { AiReplyMode, Prisma } from '@prisma/client';
import sharp from 'sharp';
import { z } from 'zod';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import { DbClient, prisma } from '../prisma/client';
import { isLiteMode } from '../utils/liteMode';
import { logger } from '../utils/logger';
import { BRAND } from '../utils/publicRecordPage';
import { ROLES } from '../utils/roles';
import { createThrottle } from '../utils/pushThrottle';
import { upcomingClosedDays } from './booking.logic';
import { bookingService, ProposalItem } from './booking.service';
import { CarRef, carsService } from './cars.service';
import { replyWindow } from './instagram.logic';
import { draftDelayedService } from './draftDelayed.service';
import { INSTAGRAM_PUSH_TOPIC, instagramHooks, instagramService } from './instagram.service';
import {
  AI_AUTHOR, AI_DEBOUNCE_MS, aiReplyDelay, AI_HISTORY_MESSAGES, AI_MODELS, aiContactText, AiHistoryMessage, AiImage, aiNowText,
  aiSkipReason, buildSystemPrompt, DEFAULT_AI_INSTRUCTIONS, DEFAULT_INSPECTION_STATIONS, imagesToLoad, isCarYear, parseBookingTime,
  aiErrorText, AiMessagePart, asDraftBookings, closedDaysText, isSameCar, matchOwnBooking, needsRecovery, AI_RECOVER_MS, OwnBooking, ownBookingsText, joinAiParts, splitAiParts, splitForInstagram, toClaudeMessages,
} from './instagramAi.logic';
import { pushInBackground, pushService } from './push.service';
import { liveEvents } from '../utils/liveEvents';
import { aiKnowledgeService } from './aiKnowledge.service';
import { vdfCatalogService } from './vdfCatalog.service';
import { wikiKeyString, wikiService } from './wiki.service';

/**
 * Нейросеть в Instagram Direct. Клиент написал → в «Автоответе» ждём AI_DEBOUNCE_MS (он часто пишет
 * несколькими сообщениями, и человек не отвечает мгновенно), в «Черновиках» — пару секунд → модель через OpenRouter (формат Anthropic Messages API) читает переписку с фото и
 * отвечает. «Черновики» — ответ ждёт менеджера над полем ввода, «Автоответ» — уходит клиенту сам.
 * Инструменты: загрузка дня, предложение записи в «Согласование», цены запчастей в магазине vdf.by,
 * передача человеку.
 */
const OPENROUTER_BASE_URL = 'https://openrouter.ai/api';
const SETTINGS_ID = 'singleton';
/** Раундов «модель вызвала инструмент → ответ инструмента» на один ответ клиенту */
const MAX_TOOL_ROUNDS = 6;
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
/** Фото уменьшаются до этого размера по большей стороне: модели хватает, токенов меньше */
const IMAGE_MAX_SIDE = 1280;
/** Сколько товаров магазина показать боту на один поиск */
const SHOP_SEARCH_LIMIT = 10;

let client: { key: string; api: Anthropic } | null = null;

function api(): Anthropic | null {
  const key = env.openrouterApiKey;
  if (!key) return null;
  if (client?.key !== key) {
    client = { key, api: new Anthropic({ apiKey: key, baseURL: OPENROUTER_BASE_URL, timeout: 90_000, maxRetries: 2 }) };
  }
  return client.api;
}

async function getSettings() {
  return prisma.aiReplySettings.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, instructions: DEFAULT_AI_INSTRUCTIONS, inspectionStations: DEFAULT_INSPECTION_STATIONS },
    update: {},
  });
}

// ─── Инструменты ─────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'check_day',
    description: 'Проверить, есть ли место на работы в выбранный день. Возвращает, помещаются ли работы, и ближайшие свободные дни, если нет.',
    input_schema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Дата в формате YYYY-MM-DD' },
        service_ids: { type: 'array', items: { type: 'string' }, description: 'id услуг из справочника, которые нужны клиенту' },
        proposal_id: { type: 'string', description: 'Клиент переносит или меняет прежнюю запись — её id из блока «Записи этого клиента»' },
      },
      required: ['date', 'service_ids'],
    },
  },
  {
    name: 'propose_booking',
    description: 'Записать клиента. Запись попадает к администратору на проверку, после неё клиенту приходит SMS. Вызывай, только когда клиент сам согласился на эту дату и время, известны год авто, имя, телефон, работы, и день проверен check_day.',
    input_schema: {
      type: 'object',
      properties: {
        proposal_id: { type: 'string', description: 'Только при изменении прежней записи — её id из блока «Записи этого клиента»' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        time: { type: 'string', description: 'HH:mm' },
        client_name: { type: 'string', description: 'Имя или ФИО клиента' },
        car: { type: 'string', description: 'Марка, модель и год автомобиля' },
        car_brand_id: { type: 'string', description: 'brand_id из car_lookup' },
        car_model_id: { type: 'string', description: 'model_id из car_lookup' },
        car_generation_id: { type: 'string', description: 'generation_id из car_lookup — поколение по году и рестайлингу' },
        car_year: { type: 'string', description: 'Год выпуска, например «2007» — со слов клиента. Не знаешь — не вызывай, сначала спроси год' },
        client_agreed: {
          type: 'string',
          description: 'Слова клиента, которыми он согласился именно на эту дату и время (или сам их назвал) — цитатой. Ответ на другой вопрос (какую машину, какие модули) — не согласие на день: тогда не вызывай, сначала спроси, удобно ли',
        },
        items: {
          type: 'array',
          description: 'Работы и товары, на которые клиент согласился, с ценой, которую ты ему назвал',
          items: {
            type: 'object',
            properties: {
              service_id: { type: 'string', description: 'id из справочника услуг' },
              price: { type: 'number', description: 'Цена за единицу, как названа клиенту (bi-led с надбавками — итоговой суммой)' },
              quantity: { type: 'integer', description: 'Количество, по умолчанию 1 (стёкла — сколько стёкол)' },
            },
            required: ['service_id', 'price'],
          },
        },
        phone: { type: 'string', description: 'Телефон клиента — на него уйдёт SMS с записью' },
        summary: { type: 'string', description: 'Коротко для администратора: что нужно клиенту, тип оптики, названная цена, договорённости' },
        admin_check: { type: 'string', description: 'Что администратору проверить или досчитать: рифлёные стёкла, обманки, неясный тип фар, свои модули клиента. Пусто, если нечего' },
      },
      required: ['date', 'time', 'client_name', 'car', 'car_year', 'client_agreed', 'items', 'phone', 'summary'],
    },
  },
  {
    name: 'car_lookup',
    description: 'Найти машину клиента в справочнике авто CRM. Вызывай, как только понятны марка и модель, — до цены: у поколения может быть notes — особенности именно этой машины (цены, что уточнить у клиента, что не делаем), они главнее общих правил. И перед propose_booking — чтобы запись открылась с машиной. Возвращает модели с поколениями и годами; поколение выбери по году и рестайлингу.',
    input_schema: {
      type: 'object',
      properties: {
        brand: { type: 'string', description: 'Марка латиницей, как в справочнике: «BMW», «Volvo», «Mercedes-Benz»' },
        model: { type: 'string', description: 'Модель: «X5», «XC90», «E-Класс»' },
      },
      required: ['brand', 'model'],
    },
  },
  {
    name: 'shop_search',
    description: 'Найти товар в нашем магазине vdf.by и его розничную цену для клиента: стёкла фар, световоды, переходные рамки, модули, запчасти. Цену можно называть, даже если товара нет в наличии.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Что ищем и для какой машины, например «стекло фары BMW E60»' } },
      required: ['query'],
    },
  },
  {
    name: 'glass_price',
    description: 'Прайс стёкол фар поставщика — только если в магазине vdf.by (shop_search) подходящего стекла нет. Только стёкла (не световоды). Цена для клиента в рублях за одну сторону (L — левая, R — правая).',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Марка, модель, кузов. Например «BMW 5 E60», «Audi A4 B6»' } },
      required: ['query'],
    },
  },
  {
    name: 'save_question',
    description: 'Записать вопрос клиента, на который в инструкции нет ответа или ты не уверен в ответе, — владелец разберёт и допишет правило. В диалоге — один вопрос: повторный вызов уточняет записанный. Клиенту об этом не говори.',
    input_schema: {
      type: 'object',
      properties: { question: { type: 'string', description: 'Вопрос клиента и чего не хватило в инструкции — коротко, с машиной' } },
      required: ['question'],
    },
  },
  {
    name: 'handoff_to_human',
    description: 'Передать диалог человеку из мастерской: дальше отвечает он. Клиенту об этом не говори.',
    input_schema: {
      type: 'object',
      properties: { reason: { type: 'string', description: 'Почему нужен человек — коротко для администратора' } },
      required: ['reason'],
    },
  },
  {
    name: 'notify_visit',
    description: 'Клиент приедет без записи (регулировка фар, осмотр, консультация) — сообщить менеджеру. Запись не создаётся, имя и телефон не нужны.',
    input_schema: {
      type: 'object',
      properties: {
        what: { type: 'string', description: 'Зачем приедет и машина. Например «регулировка фар, Honda Civic 2022»' },
        when: { type: 'string', description: 'Когда собирается приехать, если сказал. Например «сегодня после 15:00»' },
      },
      required: ['what'],
    },
  },
  {
    name: 'skip_reply',
    description: 'Не отвечать клиенту: ответ не нужен (поблагодарил, попрощался, прислал реакцию).',
    input_schema: {
      type: 'object',
      properties: { reason: { type: 'string' } },
      required: ['reason'],
    },
  },
];

const visitInput = z.object({ what: z.string(), when: z.string().optional() });
const checkDayInput = z.object({ date: z.string(), service_ids: z.array(z.string()).default([]), proposal_id: z.string().trim().optional() });
const proposeInput = z.object({
  proposal_id: z.string().trim().optional(),
  date: z.string(),
  time: z.string(),
  client_name: z.string().trim().min(1).max(200),
  car: z.string().trim().min(1).max(200),
  items: z.array(z.object({
    service_id: z.string(),
    price: z.number().min(0).max(100_000),
    quantity: z.number().int().min(1).max(20).default(1),
  })).min(1),
  car_brand_id: z.string().trim().max(100).optional(),
  car_model_id: z.string().trim().max(100).optional(),
  car_generation_id: z.string().trim().max(100).optional(),
  car_year: z.string().trim().max(10).optional(),
  client_agreed: z.string().trim().max(500).optional(),
  phone: z.string().trim().min(5).max(50),
  summary: z.string().trim().max(2000).default(''),
  admin_check: z.string().trim().max(1000).optional(),
});
const reasonInput = z.object({ reason: z.string().trim().max(1000).default('') });
const carLookupInput = z.object({ brand: z.string().trim().min(1).max(60), model: z.string().trim().min(1).max(60) });
const shopSearchInput = z.object({ query: z.string().trim().min(2).max(80) });
const questionInput = z.object({ question: z.string().trim().min(3).max(2000) });

/** Запись, которую бот предлагает создать (в «Черновиках» — по кнопке менеджера) */
export interface AiDraftBooking {
  date: string;
  time: string;
  clientName: string;
  car: string;
  phone: string | null;
  serviceIds: string[];
  services: string[];
  amount: number;
  summary: string;
  /** Позиции с согласованными ценами (старые черновики — без них) */
  items?: ProposalItem[];
  /** Машина из справочника */
  carRef?: CarRef | null;
  /** Прежнее предложение этого клиента, которое он попросил изменить */
  replaceId?: string | null;
}

interface RunState {
  mode: AiReplyMode;
  igUserId: string;
  username: string | null;
  /** Записи из этого ответа (по одной на машину) — сохраняются, только когда ответ готов */
  bookings: AiDraftBooking[];
  /** Что бот уже записал этому клиенту раньше */
  own: OwnBooking[];
  closedDays: string[];
  handoff: string | null;
  /** Приедет без записи (notify_visit) — менеджеру пуш или пометка в черновике */
  visit: string | null;
  skip: string | null;
  toolCalls: { name: string; input: unknown; result: string }[];
}

async function servicesByIds(ids: string[]) {
  const unique = [...new Set(ids)];
  const services = await prisma.service.findMany({
    where: { id: { in: unique }, isActive: true },
    select: { id: true, name: true, standardPrice: true, isProduct: true },
  });
  const missing = unique.filter(id => !services.some(s => s.id === id));
  return { services, missing, amount: services.filter(s => !s.isProduct).reduce((sum, s) => sum + s.standardPrice, 0) };
}

/** Дата и время записи — местным временем сервера (Минск) */
function bookingAt(b: Pick<AiDraftBooking, 'date' | 'time'>): Date {
  const [y, m, d] = b.date.split('-').map(Number);
  const [hh, mm] = b.time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm);
}

/** Загрузка дня с учётом записей этого же ответа и без прежних, которые они заменяют */
function loadOptions(bookings: AiDraftBooking[], replaceId?: string | null) {
  return {
    excludeIds: [replaceId, ...bookings.map(b => b.replaceId)].filter((v): v is string => !!v),
    extra: bookings.map(b => ({ at: bookingAt(b), amount: b.amount })),
  };
}

async function runTool(name: string, rawInput: unknown, state: RunState): Promise<string> {
  try {
    if (name === 'check_day') {
      const input = checkDayInput.parse(rawInput);
      const { missing, amount } = await servicesByIds(input.service_ids);
      if (missing.length) return `Ошибка: нет таких услуг: ${missing.join(', ')}`;
      const workday = parseBookingTime(input.date, '12:00', new Date(0), state.closedDays);
      if ('error' in workday) return `Ошибка: ${workday.error}`;
      const result = await bookingService.checkDay(input.date, amount, loadOptions(state.bookings, input.proposal_id));
      return JSON.stringify({
        date: input.date,
        fits: result.fits,
        nearest_free_days: result.suggestions.map(d => d.date),
      });
    }
    if (name === 'propose_booking') {
      const input = proposeInput.parse(rawInput);
      if (!isCarYear(input.car_year)) return 'Ошибка: нет года выпуска — спроси у клиента год авто и только потом записывай';
      if (!input.client_agreed) return 'Ошибка: клиент не подтвердил дату и время — спроси, удобно ли ему, и записывай после его согласия';
      const when = parseBookingTime(input.date, input.time, new Date(), state.closedDays);
      if ('error' in when) return `Ошибка: ${when.error}`;
      const items: ProposalItem[] = input.items.map(i => ({ serviceId: i.service_id, price: i.price, quantity: i.quantity }));
      const { services, missing } = await servicesByIds(items.map(i => i.serviceId));
      if (missing.length) return `Ошибка: нет таких услуг: ${missing.join(', ')}`;
      // День занимают работы по согласованным ценам, товары — нет
      const amount = items
        .filter(i => !services.find(s => s.id === i.serviceId)?.isProduct)
        .reduce((sum, i) => sum + i.price * i.quantity, 0);
      let carRef: CarRef | null = null;
      if (input.car_brand_id && input.car_model_id) {
        carRef = {
          brandId: input.car_brand_id,
          modelId: input.car_model_id,
          generationId: input.car_generation_id || null,
          year: input.car_year,
        };
        if (!await carsService.describe(carRef)) return 'Ошибка: такой машины нет в справочнике — найди её через car_lookup или не передавай car_*_id';
      }
      const own = matchOwnBooking(state.own, input.proposal_id, { car: input.car, carRef });
      if ('error' in own) return `Ошибка: ${own.error}`;
      // Повторный вызов на ту же машину в этом же ответе уточняет запись, а не добавляет вторую
      const others = state.bookings.filter(b => !isSameCar({ car: b.car, carRef: b.carRef }, { car: input.car, carRef }));
      const day = await bookingService.checkDay(input.date, amount, loadOptions(others, own.replaceId));
      if (!day.fits) {
        return `Ошибка: день занят. Ближайшие свободные: ${day.suggestions.map(d => d.date).join(', ') || 'нет в ближайший месяц'}`;
      }
      const booking: AiDraftBooking = {
        date: input.date,
        time: input.time,
        clientName: input.client_name,
        car: input.car,
        phone: input.phone,
        serviceIds: services.map(s => s.id),
        services: services.map(s => s.name),
        amount,
        summary: [
          input.admin_check && `Проверить: ${input.admin_check}`,
          input.summary,
          `Клиент согласился на время: «${input.client_agreed}»`,
        ].filter(Boolean).join('\n'),
        items,
        carRef,
        replaceId: own.replaceId,
      };
      state.bookings = [...others, booking];
      return 'Готово: клиент записан. Напиши ему, что записал, и что придёт SMS с записью и адресом.';
    }
    if (name === 'car_lookup') {
      const input = carLookupInput.parse(rawInput);
      const found = await carsService.findForBot(input.brand, input.model);
      if (!found.length) return 'В справочнике не найдено. Попробуй другое написание марки или модели; нет — записывай без car_*_id.';
      // Особенности машины — раздел вики «Для нейросети» у поколения
      const keys = found.flatMap(m => m.generations.map(g => ({ markId: m.brand_id, modelId: m.model_id, generationId: g.generation_id })));
      const notes = await wikiService.aiNotes(keys);
      return JSON.stringify(found.map(m => ({
        ...m,
        generations: m.generations.map(g => {
          const text = notes.get(wikiKeyString({ markId: m.brand_id, modelId: m.model_id, generationId: g.generation_id }));
          return text ? { ...g, notes: text } : g;
        }),
      })));
    }
    if (name === 'shop_search') {
      const { total, items } = await vdfCatalogService.search(shopSearchInput.parse(rawInput).query);
      if (!items.length) return 'Ничего не найдено. Попробуй другой запрос; не нашёл — цену не называй.';
      return JSON.stringify({
        total,
        items: items.slice(0, SHOP_SEARCH_LIMIT).map(p => ({
          title: p.title, price_byn: p.price, in_stock: p.inStock, category: p.category, url: p.url,
        })),
      });
    }
    if (name === 'glass_price') {
      const { items } = await aiKnowledgeService.searchGlassForBot(shopSearchInput.parse(rawInput).query);
      if (!items.length) return 'В прайсе не найдено. Цену не называй.';
      return JSON.stringify({ items });
    }
    if (name === 'save_question') {
      await aiKnowledgeService.add(state.igUserId, 'AI', questionInput.parse(rawInput).question, AI_AUTHOR);
      return 'Готово: вопрос записан. Клиенту об этом не пиши.';
    }
    if (name === 'handoff_to_human') {
      state.handoff = reasonInput.parse(rawInput).reason || 'без причины';
      return 'Готово: дальше ответит человек. Клиенту напиши только «Сейчас уточню этот момент» (или ничего, если клиент спросил, бот ли это) — без слов «администратор», «передал», «подключится».';
    }
    if (name === 'notify_visit') {
      const input = visitInput.parse(rawInput);
      state.visit = [input.what.trim(), input.when?.trim()].filter(Boolean).join(', ') || 'без подробностей';
      return 'Готово: менеджер узнает, что клиент приедет. Клиенту напиши, что ждём, — без записи, имени и телефона.';
    }
    if (name === 'skip_reply') {
      state.skip = reasonInput.parse(rawInput).reason || 'ответ не нужен';
      return 'Готово: ответ клиенту не отправляется. Больше ничего не пиши.';
    }
    return `Ошибка: нет инструмента ${name}`;
  } catch (err) {
    if (err instanceof z.ZodError) return `Ошибка: неверные параметры (${err.issues.map(i => i.path.join('.')).join(', ')})`;
    if (err instanceof AppError) return `Ошибка: ${err.message}`;
    throw err;
  }
}

/** Записи сохраняются по очереди: два диалога не займут одно и то же место в дне */
let bookingQueue: Promise<unknown> = Promise.resolve();

/**
 * Записи из ответа бота — в «Согласование», все вместе или ни одной. День и время проверяются заново:
 * черновик мог пролежать сутки, а день — заполниться. claim — забрать черновик (в той же транзакции)
 */
function submitBookings(
  bookings: AiDraftBooking[], igUserId: string, username: string | null, claim?: (tx: DbClient) => Promise<void>,
) {
  const task = bookingQueue.then(async () => {
    const { closedDays } = await bookingService.getSettings();
    for (let i = 0; i < bookings.length; i++) {
      const b = bookings[i];
      const when = parseBookingTime(b.date, b.time, new Date(), closedDays);
      if ('error' in when) throw new AppError(`${b.car}, ${b.date} ${b.time}: ${when.error}`, 409);
      const others = [...bookings.slice(0, i), ...bookings.slice(i + 1).map(o => ({ ...o, amount: 0 }))];
      const day = await bookingService.checkDay(b.date, b.amount, loadOptions(others, b.replaceId));
      if (!day.fits) throw new AppError(`${b.date} уже занят — договоритесь с клиентом о другом дне`, 409);
    }
    const who = username ? `Instagram @${username}` : 'Instagram';
    const saved = await prisma.$transaction(async tx => {
      await claim?.(tx);
      const rows = [];
      for (const b of bookings) {
        rows.push(await bookingService.propose(tx, {
          channel: 'instagram',
          clientName: b.clientName,
          phone: b.phone ?? undefined,
          car: b.car,
          scheduledAt: bookingAt(b),
          serviceIds: b.serviceIds,
          amount: b.amount,
          summary: [b.replaceId && 'Клиент изменил запись', who, b.summary].filter(Boolean).join('. '),
          items: b.items,
          carRef: b.carRef ?? null,
          igUserId,
          replaceId: b.replaceId,
        }));
      }
      return rows;
    });
    saved.forEach((p, i) => bookingService.announce(p, !!bookings[i].replaceId));
    return saved;
  });
  bookingQueue = task.catch(() => undefined);
  return task;
}

// ─── Фото клиента ────────────────────────────────────

/** Фото по временной ссылке Meta → JPEG до IMAGE_MAX_SIDE. Не скачалось — бот увидит «[фото]» */
async function loadImage(url: string): Promise<AiImage | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > IMAGE_MAX_BYTES) return null;
    const jpeg = await sharp(buf, { failOn: 'none' })
      .rotate()
      .resize({ width: IMAGE_MAX_SIDE, height: IMAGE_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
    return { mediaType: 'image/jpeg', data: jpeg.toString('base64') };
  } catch (err) {
    logger.warn('instagram ai: фото не загрузилось', { err });
    return null;
  }
}

// ─── Запуск ──────────────────────────────────────────

interface RunOptions {
  /** «Предложить ответ» вручную: черновик при любом режиме, даже если человек ведёт диалог */
  manual?: boolean;
  /** Второй заход после того, как запись не сохранилась */
  repeated?: boolean;
}

async function run(igUserId: string, opts: RunOptions = {}): Promise<{ outcome: string; note?: string }> {
  if (await isLiteMode()) return { outcome: 'skip', note: 'lite' };
  const settings = await getSettings();
  const mode: AiReplyMode = opts.manual ? 'DRAFT' : settings.mode;
  const [contact, recent, lastHuman, lastIncoming] = await Promise.all([
    prisma.instagramContact.findUnique({ where: { igUserId } }),
    prisma.instagramMessage.findMany({
      where: { igUserId },
      orderBy: { sentAt: 'desc' },
      take: AI_HISTORY_MESSAGES,
      select: { mid: true, fromUs: true, text: true, attachments: true, sentAt: true },
    }),
    prisma.instagramMessage.findFirst({
      where: { igUserId, fromUs: true, byAi: false },
      orderBy: { sentAt: 'desc' },
      select: { sentAt: true },
    }),
    prisma.instagramMessage.findFirst({
      where: { igUserId, fromUs: false },
      orderBy: { sentAt: 'desc' },
      select: { sentAt: true },
    }),
  ]);
  const history = recent.reverse();
  const last = history[history.length - 1] ?? null;
  const window = replyWindow(lastIncoming?.sentAt ?? null);
  const skip = aiSkipReason({
    mode,
    configured: !!api(),
    paused: !opts.manual && (contact?.aiPaused ?? false),
    lastMessage: last,
    // Сам бот отвечает только в первые сутки: метка HUMAN_AGENT — для ответов живого сотрудника
    windowOpen: mode === 'AUTO' ? window === 'open' : window !== 'closed',
    lastHumanReplyAt: opts.manual ? null : lastHuman?.sentAt ?? null,
    now: new Date(),
  });
  if (skip) {
    if (opts.manual) throw new AppError(skipMessage(skip), 400);
    return { outcome: 'skip', note: skip };
  }

  const started = Date.now();
  const state: RunState = {
    mode, igUserId, username: contact?.username ?? null, bookings: [], own: [], closedDays: [],
    handoff: null, visit: null, skip: null, toolCalls: [],
  };
  const usage = { input: 0, output: 0, cost: 0 };
  let reply = '';
  try {
    state.own = await bookingService.clientBookings(igUserId);
    state.closedDays = (await bookingService.getSettings()).closedDays;
    const services = await prisma.service.findMany({
      where: { isActive: true, isProduct: false },
      orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
      select: { id: true, name: true, standardPrice: true, estimatedTime: true, category: { select: { name: true } } },
    });
    const system: Anthropic.TextBlockParam[] = [
      {
        type: 'text',
        text: buildSystemPrompt(settings.instructions, services.map(s => ({
          id: s.id, name: s.name, category: s.category.name, price: s.standardPrice, minutes: s.estimatedTime,
        })), BRAND, { biled: settings.biledPrice, ownModules: settings.ownModulesPrice }, settings.inspectionStations),
        cache_control: { type: 'ephemeral' },
      },
      {
        type: 'text',
        text: [
          aiNowText(new Date()), closedDaysText(upcomingClosedDays(new Date(), 45, state.closedDays)),
          aiContactText(contact), ownBookingsText(state.own),
        ].filter(Boolean).join('\n'),
      },
    ];
    const asHistory = history as unknown as AiHistoryMessage[];
    const images = new Map<string, AiImage>();
    await Promise.all(imagesToLoad(asHistory).map(async ({ key, url }) => {
      const image = await loadImage(url);
      if (image) images.set(key, image);
    }));
    const messages = toClaudeMessages(asHistory, images);
    if (!messages.length) return { outcome: 'skip', note: 'empty' };

    for (let round = 0; ; round++) {
      const res = await api()!.messages.create({
        model: settings.model,
        max_tokens: 4000,
        system,
        tools: TOOLS,
        messages,
        // Переписка с клиентом — не сложная задача: меньше размышлений, быстрее и дешевле
        output_config: { effort: 'low' },
      });
      usage.input += res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
      usage.output += res.usage.output_tokens;
      usage.cost += Number((res.usage as unknown as { cost?: number }).cost) || 0;
      if (res.stop_reason === 'refusal') {
        state.handoff = 'нейросеть отказалась отвечать';
        reply = '';
        break;
      }
      const toolUses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      if (!toolUses.length || res.stop_reason !== 'tool_use') {
        reply = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('\n').trim();
        break;
      }
      if (round >= MAX_TOOL_ROUNDS) throw new Error('слишком много вызовов инструментов');
      messages.push({ role: 'assistant', content: res.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const use of toolUses) {
        const result = await runTool(use.name, use.input, state);
        state.toolCalls.push({ name: use.name, input: use.input, result });
        results.push({ type: 'tool_result', tool_use_id: use.id, content: result });
      }
      messages.push({ role: 'user', content: results });
    }

    if (state.skip) reply = '';
    // Черновик хранит части с разделителями и паузами: «Отправить» в «Директе» шлёт их отдельными сообщениями
    if (mode !== 'AUTO') reply = joinAiParts(splitAiParts(reply));
    // Пока модель думала, клиент дописал или ответил человек — этот ответ устарел
    const newest = await prisma.instagramMessage.findFirst({ where: { igUserId }, orderBy: { sentAt: 'desc' }, select: { mid: true } });
    if (newest?.mid !== last?.mid) {
      await writeLog(state, settings.model, 'stale', reply, null, usage, started);
      return { outcome: 'stale' };
    }

    const outcome = state.handoff ? 'handoff' : reply ? 'reply' : 'skip';
    if (mode === 'AUTO') {
      // Пока модель думала, бота выключили (в диалоге или совсем) — ответ и записи не нужны
      if (!await mayAutoSend(igUserId)) {
        await writeLog(state, settings.model, 'stale', reply, 'нейросеть выключили', usage, started);
        // Перешли на «Черновики» — черновик появится сам
        schedule(igUserId, 1000);
        return { outcome: 'stale' };
      }
      if (state.bookings.length) {
        try {
          await submitBookings(state.bookings, igUserId, state.username);
        } catch (err) {
          // День заняли или запись обработали, пока модель писала ответ, — пусть ответит заново, уже зная это
          if (!(err instanceof AppError) || opts.repeated) throw err;
          await writeLog(state, settings.model, 'stale', reply, err.message, usage, started);
          return await run(igUserId, { ...opts, repeated: true });
        }
      }
      const who = contact?.name || contact?.username || null;
      if (state.visit) notifyVisit(igUserId, state.visit, who);
      // Сначала пауза и пуш: не ушло сообщение — человек всё равно узнает, что клиент ждёт
      if (state.handoff) await pauseForHuman(igUserId, state.handoff, who);
      await sendAiParts(igUserId, splitAiParts(reply), new Date(), !!state.handoff);
    } else {
      await saveDraft(igUserId, reply, state);
    }
    const visit = state.visit ? `приедет без записи: ${state.visit}` : null;
    await writeLog(state, settings.model, outcome, reply, state.handoff ?? state.skip ?? visit, usage, started);
    return { outcome, note: state.handoff ?? state.skip ?? undefined };
  } catch (err) {
    logger.error('instagram ai: ответ не получен', { err, igUserId });
    await writeLog(state, settings.model, 'error', reply, err instanceof Error ? err.message.slice(0, 500) : 'ошибка', usage, started);
    if (!opts.manual) notifyAiFailure(err instanceof Error ? err.message : 'ошибка');
    if (opts.manual) {
      throw err instanceof AppError ? err : new AppError('Нейросеть не ответила, попробуйте ещё раз', 502);
    }
    return { outcome: 'error' };
  }
}

function skipMessage(reason: string) {
  if (reason === 'not-configured') return 'Нейросеть не настроена: нет ключа OpenRouter на сервере';
  if (reason === 'answered' || reason === 'no-incoming') return 'Последнее сообщение — наше: отвечать пока не на что';
  if (reason === 'window-closed') return 'Клиент писал больше 7 дней назад — ответить нельзя';
  return 'Сейчас нейросеть не может ответить';
}

const failureThrottle = createThrottle();
const FAILURE_PUSH_EVERY_MS = 3 * 60 * 60 * 1000;

/** Нейросеть не ответила клиенту — менеджеры должны ответить сами. Не чаще раза в 3 часа */
function notifyAiFailure(message: string) {
  if (!failureThrottle.allow('error', FAILURE_PUSH_EVERY_MS)) return;
  pushInBackground(() => pushService.sendToRoleTopic(ROLES.MANAGER, INSTAGRAM_PUSH_TOPIC, {
    title: 'Нейросеть не отвечает клиентам',
    body: `${aiErrorText(message)}. Ответьте в «Директе» сами`.slice(0, 200),
    url: '/direct',
    tag: 'instagram-ai-error',
  }));
}

async function saveDraft(igUserId: string, reply: string, state: RunState) {
  const note = [
    state.handoff ? `Нужен администратор: ${state.handoff}` : state.skip && !reply ? `Отвечать не нужно: ${state.skip}` : null,
    state.visit ? `Приедет без записи: ${state.visit}` : null,
  ].filter(Boolean).join('\n') || null;
  const data = {
    aiDraft: reply || null,
    aiDraftBooking: state.bookings.length ? (state.bookings as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
    aiDraftNote: note,
    aiDraftAt: new Date(),
  };
  await prisma.instagramContact.upsert({ where: { igUserId }, create: { igUserId, ...data }, update: data });
  // Черновик — сразу на открытой странице
  liveEvents.publish({ type: 'instagram', igUserId });
}

async function pauseForHuman(igUserId: string, reason: string, who: string | null) {
  await prisma.instagramContact.upsert({
    where: { igUserId },
    create: { igUserId, aiPaused: true, aiPauseReason: reason, waitingHumanSince: new Date() },
    update: { aiPaused: true, aiPauseReason: reason, waitingHumanSince: new Date() },
  });
  liveEvents.publish({ type: 'instagram', igUserId });
  pushInBackground(() => pushService.sendToRoleTopic(ROLES.MANAGER, INSTAGRAM_PUSH_TOPIC, {
    title: 'Директ: нужен администратор',
    body: `${who ?? 'Клиент'}: ${reason}`.slice(0, 200),
    url: `/direct?u=${encodeURIComponent(igUserId)}`,
    tag: `instagram-${igUserId}`,
  }));
}

function notifyVisit(igUserId: string, visit: string, who: string | null) {
  pushInBackground(() => pushService.sendToRoleTopic(ROLES.MANAGER, INSTAGRAM_PUSH_TOPIC, {
    title: 'Директ: приедет без записи',
    body: `${who ?? 'Клиент'}: ${visit}`.slice(0, 200),
    url: `/direct?u=${encodeURIComponent(igUserId)}`,
    tag: `instagram-visit-${igUserId}`,
  }));
}

async function writeLog(
  state: RunState, model: string, outcome: string, reply: string, note: string | null,
  usage: { input: number; output: number; cost: number }, started: number,
) {
  await prisma.instagramAiLog.create({
    data: {
      igUserId: state.igUserId,
      mode: state.mode,
      model,
      outcome,
      reply: reply || null,
      note,
      toolCalls: state.toolCalls.length ? (state.toolCalls as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      inputTokens: usage.input,
      outputTokens: usage.output,
      cost: usage.cost,
      durationMs: Date.now() - started,
    },
  }).catch(err => logger.warn('instagram ai: журнал не записан', { err }));
}

// ─── Автоответ: сообщения по очереди, после паузы — только если в диалоге тихо ──

const delayedSends = new Map<string, NodeJS.Timeout>();
/** Сервер лежал дольше — отложенное сообщение уже не отправляем */
const DELAYED_MAX_LATE_MS = 10 * 60 * 1000;

/** Отложенное сообщение — ещё и в базе: перезапуск сервера его не теряет (recover) */
interface DelayedParts { parts: AiMessagePart[]; since: string; sendAt: string }

async function cancelDelayed(igUserId: string) {
  clearTimeout(delayedSends.get(igUserId));
  delayedSends.delete(igUserId);
  await prisma.instagramContact.updateMany({ where: { igUserId, aiDelayed: { not: Prisma.DbNull } }, data: { aiDelayed: Prisma.DbNull } });
}

async function cancelAllDelayed() {
  delayedSends.forEach(clearTimeout);
  delayedSends.clear();
  await prisma.instagramContact.updateMany({ where: { aiDelayed: { not: Prisma.DbNull } }, data: { aiDelayed: Prisma.DbNull } });
}

/** Бот ещё включён: режим «Автоответ», в диалоге не на паузе. Проверяется перед каждым сообщением */
async function mayAutoSend(igUserId: string): Promise<boolean> {
  if (await isLiteMode()) return false;
  const [settings, contact] = await Promise.all([
    getSettings(),
    prisma.instagramContact.findUnique({ where: { igUserId }, select: { aiPaused: true } }),
  ]);
  return settings.mode === 'AUTO' && !contact?.aiPaused;
}

function armDelayed(igUserId: string, parts: AiMessagePart[], since: Date, delayMs: number) {
  clearTimeout(delayedSends.get(igUserId));
  delayedSends.set(igUserId, setTimeout(() => {
    sendDelayed(igUserId, parts, since).catch(err => logger.error('instagram ai: отложенное сообщение не отправлено', { err, igUserId }));
  }, delayMs));
}

/**
 * Части ответа до первой паузы уходят сразу, остальные — через паузу («Вас записать?» через 30 с
 * после цены). Клиент или человек за это время написали — отложенное не отправляется.
 * handoff — прощальное сообщение перед передачей человеку: пауза в диалоге уже стоит, она его не держит
 */
async function sendAiParts(igUserId: string, parts: AiMessagePart[], since: Date, handoff = false) {
  await cancelDelayed(igUserId);
  for (let i = 0; i < parts.length; i++) {
    if (i > 0 && parts[i].delayMs > 0) {
      if (handoff) return;
      const rest = parts.slice(i);
      const delayed: DelayedParts = {
        parts: rest, since: since.toISOString(), sendAt: new Date(Date.now() + parts[i].delayMs).toISOString(),
      };
      await prisma.instagramContact.upsert({
        where: { igUserId },
        create: { igUserId, aiDelayed: delayed as unknown as Prisma.InputJsonValue },
        update: { aiDelayed: delayed as unknown as Prisma.InputJsonValue },
      });
      armDelayed(igUserId, rest, since, parts[i].delayMs);
      return;
    }
    if (!handoff && !await mayAutoSend(igUserId)) return;
    for (const chunk of splitForInstagram(parts[i].text)) {
      await instagramService.send(igUserId, chunk, { name: AI_AUTHOR }, true);
    }
  }
}

async function sendDelayed(igUserId: string, parts: AiMessagePart[], since: Date) {
  // Сначала убираем из базы: перезапуск посреди отправки не пришлёт клиенту то же самое дважды
  await cancelDelayed(igUserId);
  const interrupted = await prisma.instagramMessage.findFirst({
    where: { igUserId, sentAt: { gt: since }, OR: [{ fromUs: false }, { fromUs: true, byAi: false }] },
    select: { id: true },
  });
  if (interrupted) return;
  await sendAiParts(igUserId, [{ ...parts[0], delayMs: 0 }, ...parts.slice(1)], since);
}

// ─── Очередь: ждём, пока клиент допишет; один запуск на диалог за раз ──

const timers = new Map<string, NodeJS.Timeout>();
const running = new Set<string>();
const again = new Set<string>();

function schedule(igUserId: string, delay = AI_DEBOUNCE_MS) {
  clearTimeout(timers.get(igUserId));
  timers.set(igUserId, setTimeout(() => {
    timers.delete(igUserId);
    start(igUserId);
  }, delay));
}

function start(igUserId: string) {
  if (running.has(igUserId)) {
    again.add(igUserId);
    return;
  }
  running.add(igUserId);
  run(igUserId)
    .catch(err => logger.error('instagram ai: сбой запуска', { err, igUserId }))
    .finally(() => finish(igUserId));
}

/** Запуск закончился. Клиент написал, пока он шёл, — отвечаем и на это */
function finish(igUserId: string) {
  running.delete(igUserId);
  if (again.delete(igUserId)) schedule(igUserId, 1000);
}

async function clearDraft(igUserId: string) {
  const { count } = await prisma.instagramContact.updateMany({
    where: { igUserId, OR: [{ aiDraft: { not: null } }, { aiDraftNote: { not: null } }, { aiDraftBooking: { not: Prisma.DbNull } }] },
    data: { aiDraft: null, aiDraftBooking: Prisma.DbNull, aiDraftNote: null, aiDraftAt: null },
  });
  if (count) liveEvents.publish({ type: 'instagram', igUserId });
}

instagramHooks.onIncoming = (igUserId) => {
  // Клиент написал, пока ждало «Вас записать?», — бот ответит заново с учётом нового
  cancelDelayed(igUserId).catch(err => logger.warn('instagram ai: отложенное сообщение не отменено', { err }));
  draftDelayedService.cancel(igUserId).catch(err => logger.warn('instagram: отложенная часть черновика не отменена', { err }));
  // Прежний черновик отвечал на старые сообщения — убираем, новый будет после паузы
  clearDraft(igUserId).catch(err => logger.warn('instagram ai: черновик не очищен', { err }));
  getSettings()
    .then(s => schedule(igUserId, aiReplyDelay(s.mode)))
    .catch(err => {
      logger.warn('instagram ai: настройки не прочитаны', { err });
      schedule(igUserId);
    });
};
instagramHooks.onOutgoing = (igUserId) => {
  clearDraft(igUserId).catch(err => logger.warn('instagram ai: черновик не очищен', { err }));
};

// ─── Для раздела «Директ» и настроек ─────────────────

export const instagramAiService = {
  async settings() {
    const s = await getSettings();
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [stats] = await prisma.$queryRaw<{ runs: number; replies: number; cost: number }[]>`
      SELECT count(*)::int AS runs,
        count(*) FILTER (WHERE outcome IN ('reply', 'handoff'))::int AS replies,
        coalesce(sum(cost), 0)::float AS cost
      FROM "InstagramAiLog" WHERE "createdAt" >= ${since}`;
    // Последний запуск не удался — видно в настройках, а не только в логе
    const last = await prisma.instagramAiLog.findFirst({ orderBy: { createdAt: 'desc' }, select: { outcome: true, note: true, createdAt: true } });
    return {
      mode: s.mode,
      model: s.model,
      instructions: s.instructions,
      biledPrice: s.biledPrice,
      ownModulesPrice: s.ownModulesPrice,
      inspectionStations: s.inspectionStations,
      updatedAt: s.updatedAt,
      updatedByName: s.updatedByName,
      models: AI_MODELS,
      defaultInstructions: DEFAULT_AI_INSTRUCTIONS,
      configured: !!env.openrouterApiKey,
      lastError: last?.outcome === 'error' ? { at: last.createdAt, message: aiErrorText(last.note ?? 'ошибка') } : null,
      last30Days: stats ?? { runs: 0, replies: 0, cost: 0 },
    };
  },

  async updateSettings(
    { baseInstructions, ...data }: {
      mode: AiReplyMode; model: string; instructions: string; biledPrice: number; ownModulesPrice: number;
      inspectionStations: string;
      /** «Знания и правила», с которых начинали правку: за это время их мог дополнить другой менеджер */
      baseInstructions?: string;
    },
    userName: string,
  ) {
    if (!AI_MODELS.some(m => m.id === data.model)) throw new AppError('Неизвестная модель', 400);
    await getSettings();
    const { count } = await prisma.aiReplySettings.updateMany({
      where: { id: SETTINGS_ID, ...(baseInstructions !== undefined && { instructions: baseInstructions }) },
      data: { ...data, updatedByName: userName },
    });
    if (!count) throw new AppError('«Знания и правила» изменил другой сотрудник, пока вы правили. Ваш текст остался в поле', 409);
    if (data.mode !== 'AUTO') await cancelAllDelayed();
    return instagramAiService.settings();
  },

  /** «Предложить ответ» в диалоге: черновик сейчас, без паузы */
  async suggest(igUserId: string) {
    if (running.has(igUserId)) throw new AppError('Нейросеть уже готовит ответ', 409);
    running.add(igUserId);
    try {
      return await run(igUserId, { manual: true });
    } finally {
      finish(igUserId);
    }
  },

  async dismissDraft(igUserId: string) {
    await clearDraft(igUserId);
  },

  /** Запись из черновика — в «Согласование» (режим «Черновики»: решает менеджер) */
  async createDraftBooking(igUserId: string) {
    const contact = await prisma.instagramContact.findUnique({ where: { igUserId } });
    const bookings = asDraftBookings<AiDraftBooking>(contact?.aiDraftBooking);
    if (!bookings.length) throw new AppError('Нейросеть не предлагала запись', 404);
    const saved = await submitBookings(bookings, igUserId, contact?.username ?? null, async tx => {
      // Два менеджера нажали одновременно — запись создаст только первый
      const { count } = await tx.instagramContact.updateMany({
        where: { igUserId, aiDraftAt: contact!.aiDraftAt, aiDraftBooking: { not: Prisma.DbNull } },
        data: { aiDraftBooking: Prisma.DbNull },
      });
      if (!count) throw new AppError('Черновик уже отправили или он обновился — посмотрите диалог', 409);
    });
    return { ids: saved.map(p => p.id) };
  },

  /** Бот в диалоге: выключить (ведёт человек) или вернуть */
  async setPaused(igUserId: string, paused: boolean) {
    await prisma.instagramContact.upsert({
      where: { igUserId },
      create: { igUserId, aiPaused: paused, aiPauseReason: paused ? 'выключено вручную' : null },
      update: { aiPaused: paused, aiPauseReason: paused ? 'выключено вручную' : null },
    });
    if (paused) {
      clearTimeout(timers.get(igUserId));
      timers.delete(igUserId);
      await cancelDelayed(igUserId);
    } else {
      // Вернули бота — диалог снова ведёт он
      await instagramService.clearWaiting(igUserId);
    }
    // Вернули бота, а клиент ждёт ответа — пусть ответит
    if (!paused) schedule(igUserId, 1000);
  },

  /**
   * После перезапуска сервера: таймеры были в памяти. Отложенное («Вас записать?») отправляем или
   * доотсчитываем, а на сообщения клиентов, до которых бот не дошёл, — отвечаем
   */
  async recover() {
    if (!api() || await isLiteMode()) return;
    const settings = await getSettings();
    if (settings.mode === 'OFF') return;
    const now = new Date();
    if (settings.mode === 'AUTO') {
      const waiting = await prisma.instagramContact.findMany({ where: { aiDelayed: { not: Prisma.DbNull } }, select: { igUserId: true, aiDelayed: true } });
      for (const c of waiting) {
        const d = c.aiDelayed as unknown as DelayedParts;
        const late = now.getTime() - new Date(d.sendAt).getTime();
        // Сервер лежал долго — вопрос уже не к месту
        if (late > DELAYED_MAX_LATE_MS) await cancelDelayed(c.igUserId);
        else armDelayed(c.igUserId, d.parts, new Date(d.since), Math.max(1000, -late));
      }
    }
    const lasts = await prisma.$queryRaw<{ igUserId: string; fromUs: boolean; sentAt: Date; lastRunAt: Date | null }[]>`
      SELECT m."igUserId", m."fromUs", m."sentAt",
        (SELECT max(l."createdAt") FROM "InstagramAiLog" l WHERE l."igUserId" = m."igUserId" AND l.outcome <> 'stale') AS "lastRunAt"
      FROM (
        SELECT DISTINCT ON ("igUserId") "igUserId", "fromUs", "sentAt" FROM "InstagramMessage" ORDER BY "igUserId", "sentAt" DESC
      ) m
      WHERE NOT m."fromUs" AND m."sentAt" >= ${new Date(now.getTime() - AI_RECOVER_MS)}`;
    const missed = lasts.filter(l => needsRecovery(l, l.lastRunAt, now));
    // Не все разом: у OpenRouter предел запросов
    missed.forEach((l, i) => schedule(l.igUserId, 2000 + i * 3000));
    if (missed.length) logger.info('instagram ai: ответы после перезапуска', { count: missed.length });
  },
};

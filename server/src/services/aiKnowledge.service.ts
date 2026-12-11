import { AiQuestionSource, AiQuestionStatus } from '@prisma/client';
import { AppError } from '../middleware/errorHandler';
import { prisma } from '../prisma/client';
import {
  appendKnowledge, GLASS_MAX_ROWS, glassClientPrice, glassSide, isGlassRow, parseGlassTable, searchGlass,
} from './aiKnowledge.logic';
import { currencyService } from './currency.service';

/**
 * Раздел «Нейросеть»: вопросы на разбор (бот не знал ответа или менеджер отправил диалог) и прайс
 * стёкол поставщика, по которому бот называет цену, если товара нет в магазине vdf.by
 */
const SETTINGS_ID = 'singleton';
const QUESTION_MAX = 2000;
/** Предел «Знаний и правил» (как в проверке настроек) */
export const KNOWLEDGE_MAX = 50_000;

async function usdRate(): Promise<number> {
  const { rates } = await currencyService.getRates();
  const rate = rates.USD.nbrb;
  if (!rate) throw new AppError('Нет курса доллара Нацбанка', 502);
  return rate;
}

async function markupUsd(): Promise<number> {
  const s = await prisma.aiReplySettings.findUnique({ where: { id: SETTINGS_ID }, select: { glassMarkupUsd: true } });
  return s?.glassMarkupUsd ?? 20;
}

export const aiKnowledgeService = {
  // ─── Вопросы на разбор ─────────────────────────────

  async questions(status: AiQuestionStatus) {
    const items = await prisma.aiQuestion.findMany({
      where: { status },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const contacts = await prisma.instagramContact.findMany({
      where: { igUserId: { in: [...new Set(items.map(q => q.igUserId))] } },
      select: { igUserId: true, name: true, username: true },
    });
    const byId = new Map(contacts.map(c => [c.igUserId, c]));
    return items.map(q => ({
      ...q,
      contactName: byId.get(q.igUserId)?.name ?? null,
      contactUsername: byId.get(q.igUserId)?.username ?? null,
    }));
  },

  openCount() {
    return prisma.aiQuestion.count({ where: { status: 'OPEN' } });
  },

  /** Вопрос от бота (инструмент save_question) или диалог «На разбор» от менеджера */
  async add(igUserId: string, source: AiQuestionSource, question: string, createdByName: string | null) {
    const text = question.trim().slice(0, QUESTION_MAX);
    if (!text) throw new AppError('Пустой вопрос', 400);
    // В диалоге у бота один открытый вопрос: повторный (тот же разговор другими словами) уточняет его
    if (source === 'AI') {
      const open = await prisma.aiQuestion.findFirst({ where: { igUserId, status: 'OPEN', source }, orderBy: { createdAt: 'desc' } });
      if (open) return open.question === text ? open : prisma.aiQuestion.update({ where: { id: open.id }, data: { question: text } });
    }
    return prisma.aiQuestion.create({ data: { igUserId, source, question: text, createdByName } });
  },

  async update(id: string, data: { answer?: string | null; status?: AiQuestionStatus }, userName: string) {
    const q = await prisma.aiQuestion.findUnique({ where: { id } });
    if (!q) throw new AppError('Вопрос не найден', 404);
    const resolving = data.status === 'RESOLVED' && q.status !== 'RESOLVED';
    return prisma.aiQuestion.update({
      where: { id },
      data: {
        ...(data.answer !== undefined ? { answer: data.answer?.trim() || null } : {}),
        ...(data.status ? { status: data.status } : {}),
        ...(resolving ? { resolvedAt: new Date(), resolvedByName: userName } : {}),
        ...(data.status === 'OPEN' ? { resolvedAt: null, resolvedByName: null } : {}),
      },
    });
  },

  /** Ответ → в конец «Знаний и правил», вопрос разобран */
  async toKnowledge(id: string, text: string, userName: string) {
    const add = text.trim();
    if (!add) throw new AppError('Пустой текст', 400);
    return prisma.$transaction(async tx => {
      const q = await tx.aiQuestion.findUnique({ where: { id } });
      if (!q) throw new AppError('Вопрос не найден', 404);
      const s = await tx.aiReplySettings.findUnique({ where: { id: SETTINGS_ID }, select: { instructions: true } });
      const instructions = appendKnowledge(s?.instructions ?? '', add);
      if (instructions.length > KNOWLEDGE_MAX) throw new AppError('«Знания и правила» стали бы слишком длинными', 400);
      await tx.aiReplySettings.upsert({
        where: { id: SETTINGS_ID },
        create: { id: SETTINGS_ID, instructions, updatedByName: userName },
        update: { instructions, updatedByName: userName },
      });
      return tx.aiQuestion.update({
        where: { id },
        data: { answer: add, status: 'RESOLVED', resolvedAt: new Date(), resolvedByName: userName },
      });
    });
  },

  async remove(id: string) {
    const { count } = await prisma.aiQuestion.deleteMany({ where: { id } });
    if (!count) throw new AppError('Вопрос не найден', 404);
  },

  // ─── Прайс стёкол ──────────────────────────────────

  async glass() {
    const [rows, s] = await Promise.all([
      prisma.glassPrice.findMany({ orderBy: { name: 'asc' } }),
      prisma.aiReplySettings.findUnique({
        where: { id: SETTINGS_ID }, select: { glassMarkupUsd: true, glassUpdatedAt: true, glassUpdatedByName: true },
      }),
    ]);
    const rate = await usdRate().catch(() => null);
    const markup = s?.glassMarkupUsd ?? 20;
    return {
      markupUsd: markup,
      updatedAt: s?.glassUpdatedAt ?? null,
      updatedByName: s?.glassUpdatedByName ?? null,
      usdRate: rate,
      rows: rows.map(r => ({
        id: r.id, name: r.name, stock: r.stock, priceUsd: r.priceUsd,
        // Не стекло (световоды, крышки) нейросеть по прайсу не продаёт
        clientPrice: rate && isGlassRow(r.name) ? glassClientPrice(r.priceUsd, markup, rate) : null,
      })),
    };
  },

  /** Новая таблица целиком заменяет прежнюю */
  async replaceGlass(text: string, userName: string) {
    const rows = parseGlassTable(text);
    if (!rows.length) throw new AppError('Не нашлось строк: нужны три столбца — название, остаток, цена', 400);
    if (rows.length > GLASS_MAX_ROWS) throw new AppError(`Больше ${GLASS_MAX_ROWS} строк — это точно прайс стёкол?`, 400);
    await prisma.$transaction(async tx => {
      await tx.glassPrice.deleteMany({});
      await tx.glassPrice.createMany({ data: rows });
      await tx.aiReplySettings.upsert({
        where: { id: SETTINGS_ID },
        create: { id: SETTINGS_ID, glassUpdatedAt: new Date(), glassUpdatedByName: userName },
        update: { glassUpdatedAt: new Date(), glassUpdatedByName: userName },
      });
    });
    return aiKnowledgeService.glass();
  },

  async setGlassMarkup(markup: number) {
    await prisma.aiReplySettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, glassMarkupUsd: markup },
      update: { glassMarkupUsd: markup },
    });
    return aiKnowledgeService.glass();
  },

  /** Для бота: стёкла из прайса по запросу с ценой для клиента в рублях за сторону */
  async searchGlassForBot(query: string) {
    const all = await prisma.glassPrice.findMany({ select: { name: true, stock: true, priceUsd: true } });
    const found = searchGlass(all.filter(r => isGlassRow(r.name)), query);
    if (!found.length) return { items: [] };
    const [rate, markup] = await Promise.all([usdRate(), markupUsd()]);
    return {
      items: found.map(r => ({
        name: r.name,
        side: glassSide(r.name),
        price_byn_per_side: glassClientPrice(r.priceUsd, markup, rate),
        in_stock: r.stock > 0,
      })),
    };
  },
};

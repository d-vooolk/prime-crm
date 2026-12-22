import { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler';
import { parse, dateString } from '../middleware/validate';
import { wikiService, isWikiReviewer, WikiKey } from '../services/wiki.service';
import { wikiProposalsService } from '../services/wikiProposals.service';
import { vdfCatalogService } from '../services/vdfCatalog.service';
import { polishText, MAX_POLISH_TEXT } from '../services/textPolish.service';
import { decodeOriginalName, WIKI_MEDIA_DIR } from '../utils/uploads';
import type { UploadedMedia } from '../utils/mediaUpload';
import { createImageVariants } from '../utils/wikiImages';

const keySchema = z.object({
  markId: z.string().min(1),
  modelId: z.string().min(1),
  generationId: z.string().min(1),
});

function parseKey(source: unknown): WikiKey {
  const result = keySchema.safeParse(source);
  if (!result.success) throw new AppError('Не выбран автомобиль', 400, result.error.flatten());
  return result.data;
}

/** Версия правки, которую видел проверяющий (updatedAt); старые вкладки её не присылают */
const seenSchema = z.object({ seenAt: dateString().optional() });
const seenAtOf = (req: Request) => parse(seenSchema, req.body ?? {}).seenAt;

// Сумму премии проверяющий может уменьшить (частичная оплата) или изменить; без суммы — из настроек
const requestChangesSchema = z.object({
  comment: z.string().trim().min(1, 'Напишите, что нужно доработать').max(3000),
});

const editTextSchema = z.object({ text: z.string().max(100_000) });

const revisionStatusSchema = z.object({ status: z.enum(['PENDING', 'REWORK', 'DONE']).default('PENDING') });

const polishSchema = z.object({
  text: z.string().trim().min(1, 'Нет текста').max(MAX_POLISH_TEXT, `Текст длиннее ${MAX_POLISH_TEXT} знаков — поправьте его частями`),
});

const rewardSchema = z.object({
  amount: z.number().positive('Сумма премии должна быть больше нуля').finite().optional(),
});

/** Раздел карточки: пусто — «Общее» */
const sectionIdSchema = z.preprocess(v => (v === '' ? null : v), z.string().min(1).max(50).nullable().optional())
  .transform(v => v ?? null);

const sectionSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название раздела').max(100),
  serviceIds: z.array(z.string().min(1).max(50)).max(1000),
});

const catalogQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  category: z.string().trim().min(1).max(50).optional(),
  type: z.string().trim().min(1).max(20).optional(),
  types: z.literal('1').optional(),
  offset: z.coerce.number().int().min(0).max(10_000).optional(),
});

// id товара vdf.by — slug, у рамок в нём название машины, поэтому длиннее обычных id
const productSchema = z.object({ productId: z.string().trim().min(1).max(200) });

function requireReviewer(req: Request) {
  if (!isWikiReviewer(req.user!)) throw new AppError('Недостаточно прав', 403);
}

export const wikiController = {
  async getEntry(req: Request, res: Response) {
    const entry = await wikiService.getEntry(parseKey(req.query));
    res.json({ data: entry });
  },

  async listEntries(_req: Request, res: Response) {
    res.json({ data: await wikiService.listEntries() });
  },

  async saveContent(req: Request, res: Response) {
    const { content, baseContent, sectionId, ...key } = req.body as Record<string, unknown>;
    if (typeof content !== 'string') throw new AppError('Нет текста', 400);
    const entry = await wikiService.saveContent(parseKey(key), parse(sectionIdSchema, sectionId), content, req.user!,
      parse(z.string().optional(), baseContent));
    res.json({ data: entry });
  },

  /** Текст из поля правки → нейросеть; ничего не сохраняет, результат подставляется в поле */
  async polish(req: Request, res: Response) {
    const { text } = parse(polishSchema, req.body);
    res.json({ data: { text: await polishText(text) } });
  },

  async uploadMedia(req: Request, res: Response) {
    const upload = res.locals.media as UploadedMedia;
    let key: WikiKey;
    let sectionId: string | null;
    try {
      key = parseKey(req.body);
      sectionId = parse(sectionIdSchema, (req.body as Record<string, unknown>).sectionId);
    } catch (e) {
      fs.promises.unlink(path.join(WIKI_MEDIA_DIR, upload.filename)).catch(() => {});
      throw e;
    }
    const type = upload.kind === 'video' ? 'VIDEO' : 'PHOTO';
    // Сжимаем до записи в БД: в ответе и при следующем открытии карточки уже есть лёгкие варианты
    const variants = type === 'PHOTO' ? await createImageVariants(upload.filename) : undefined;
    const media = await wikiService.addMedia(key, sectionId, {
      filename: upload.filename,
      originalName: decodeOriginalName(upload.originalName),
      size: upload.size,
      type,
      variants,
    }, req.user!);
    res.status(201).json({ data: media });
  },

  async deleteMedia(req: Request, res: Response) {
    await wikiService.deleteMedia(String(req.params.id), req.user!);
    res.json({ data: { ok: true } });
  },

  async catalog(req: Request, res: Response) {
    const { q, category, type, types, offset } = parse(catalogQuerySchema, req.query);
    if (q && q.length >= 2) {
      res.json({ data: await vdfCatalogService.search(q, offset) });
      return;
    }
    if (category && type) {
      res.json({ data: await vdfCatalogService.byFrameType(category, type) });
      return;
    }
    if (category && types) {
      res.json({ data: { types: await vdfCatalogService.frameTypes(category) } });
      return;
    }
    if (category) {
      res.json({ data: await vdfCatalogService.byCategory(category, offset) });
      return;
    }
    res.json({ data: { categories: await vdfCatalogService.categories() } });
  },

  async addProduct(req: Request, res: Response) {
    const { productId, sectionId, ...key } = req.body as Record<string, unknown>;
    const entry = await wikiService.addProduct(
      parseKey(key),
      parse(sectionIdSchema, sectionId),
      parse(productSchema, { productId }).productId,
      req.user!,
    );
    res.status(201).json({ data: entry });
  },

  async removeProduct(req: Request, res: Response) {
    await wikiService.removeProduct(String(req.params.id));
    res.json({ data: { ok: true } });
  },

  async pendingCount(req: Request, res: Response) {
    // Проверяющим — правки на проверке, сотрудникам — свои правки, возвращённые на доработку
    const count = isWikiReviewer(req.user!) ? await wikiService.pendingCount() : await wikiService.reworkCount(req.user!);
    res.json({ data: { count } });
  },

  async listRevisions(req: Request, res: Response) {
    requireReviewer(req);
    const { status } = parse(revisionStatusSchema, req.query);
    res.json({ data: await wikiService.listRevisions(status) });
  },

  async markReviewed(req: Request, res: Response) {
    requireReviewer(req);
    await wikiService.markReviewed(String(req.params.id), req.user!, seenAtOf(req));
    res.json({ data: { ok: true } });
  },

  /** Предложение оптовика vdf.by: принять — дописать в карточку, отклонить — удалить его файлы */
  async acceptProposal(req: Request, res: Response) {
    requireReviewer(req);
    await wikiProposalsService.accept(String(req.params.id), req.user!, seenAtOf(req));
    res.json({ data: { ok: true } });
  },

  async rejectProposal(req: Request, res: Response) {
    requireReviewer(req);
    await wikiProposalsService.reject(String(req.params.id), req.user!, seenAtOf(req));
    res.json({ data: { ok: true } });
  },

  /** Проверяющий сам правит текст правки или предложения оптовика */
  async editRevisionText(req: Request, res: Response) {
    requireReviewer(req);
    const { text } = parse(editTextSchema, req.body);
    await wikiService.editText(String(req.params.id), text, req.user!, seenAtOf(req));
    res.json({ data: { ok: true } });
  },

  async requestChanges(req: Request, res: Response) {
    requireReviewer(req);
    const { comment } = parse(requestChangesSchema, req.body);
    await wikiService.requestChanges(String(req.params.id), comment, req.user!, seenAtOf(req));
    res.json({ data: { ok: true } });
  },

  async listRework(req: Request, res: Response) {
    res.json({ data: await wikiService.listRework(req.user!) });
  },

  async resubmit(req: Request, res: Response) {
    await wikiService.resubmit(String(req.params.id), req.user!);
    res.json({ data: { ok: true } });
  },

  async reward(req: Request, res: Response) {
    requireReviewer(req);
    const result = rewardSchema.safeParse(req.body ?? {});
    if (!result.success) {
      throw new AppError(result.error.errors[0]?.message ?? 'Некорректная сумма премии', 400);
    }
    await wikiService.reward(String(req.params.id), req.user!, result.data.amount, seenAtOf(req));
    res.json({ data: { ok: true } });
  },

  async listSections(_req: Request, res: Response) {
    res.json({ data: await wikiService.listSections() });
  },

  async createSection(req: Request, res: Response) {
    res.status(201).json({ data: await wikiService.createSection(parse(sectionSchema, req.body)) });
  },

  async updateSection(req: Request, res: Response) {
    res.json({ data: await wikiService.updateSection(String(req.params.id), parse(sectionSchema.partial(), req.body)) });
  },

  async deleteSection(req: Request, res: Response) {
    res.json({ data: await wikiService.deleteSection(String(req.params.id)) });
  },

  async getSettings(_req: Request, res: Response) {
    res.json({ data: await wikiService.getSettings() });
  },

  async updateSettings(req: Request, res: Response) {
    requireReviewer(req);
    const result = z.object({ bonusAmount: z.number().min(0) }).safeParse(req.body);
    if (!result.success) throw new AppError('Некорректный размер премии', 400);
    res.json({ data: await wikiService.updateSettings(result.data) });
  },
};

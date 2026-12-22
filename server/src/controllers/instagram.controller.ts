import { Request, Response } from 'express';
import { z } from 'zod';
import { instagramService } from '../services/instagram.service';
import { instagramAiService } from '../services/instagramAi.service';
import { draftDelayedService } from '../services/draftDelayed.service';
import { aiKnowledgeService, KNOWLEDGE_MAX } from '../services/aiKnowledge.service';
import { instagramQuickRepliesService } from '../services/instagramQuickReplies.service';
import { IG_MESSAGE_MAX } from '../services/instagram.logic';
import { parse } from '../middleware/validate';
import { liveEvents } from '../utils/liveEvents';

/** Instagram-scoped id собеседника — число строкой */
const igUserId = z.string().trim().regex(/^\d{1,40}$/, 'Некорректный собеседник');
const aiSettingsSchema = z.object({
  mode: z.enum(['OFF', 'DRAFT', 'AUTO']),
  model: z.string().trim().min(1).max(100),
  instructions: z.string().max(KNOWLEDGE_MAX),
  baseInstructions: z.string().max(KNOWLEDGE_MAX).optional(),
  biledPrice: z.number().positive().max(100_000),
  ownModulesPrice: z.number().positive().max(100_000),
  inspectionStations: z.string().max(2000),
});
const pausedSchema = z.object({ paused: z.boolean() });
const questionId = z.string().trim().min(1).max(40);
const questionsQuery = z.object({ status: z.enum(['OPEN', 'RESOLVED']).default('OPEN') });
const toReviewSchema = z.object({ note: z.string().trim().max(2000).default('') });
const questionUpdateSchema = z.object({
  answer: z.string().max(5000).nullable().optional(),
  status: z.enum(['OPEN', 'RESOLVED']).optional(),
});
const knowledgeSchema = z.object({ text: z.string().trim().min(1, 'Пустой текст').max(5000) });
const glassSchema = z.object({ text: z.string().min(1).max(2_000_000) });
const markupSchema = z.object({ markupUsd: z.number().min(0).max(1000) });
const notificationsSchema = z.object({ muted: z.boolean() });
const quickReplyId = z.string().trim().min(1).max(40);
const quickReplySchema = z.object({
  title: z.string().trim().min(1, 'Введите название').max(100),
  text: z.string().trim().min(1, 'Введите текст').max(IG_MESSAGE_MAX),
});
const sendSchema = z.object({
  text: z.string().trim().min(1, 'Пустое сообщение').max(IG_MESSAGE_MAX, `Не больше ${IG_MESSAGE_MAX} знаков`),
});
/** Части черновика после паузы; afterId — первая отправленная часть */
const delayedSchema = z.object({
  afterId: z.string().trim().min(1).max(40),
  parts: z.array(z.object({
    text: z.string().trim().min(1).max(10_000),
    delayMs: z.number().int().min(0).max(10 * 60 * 1000),
  })).min(1).max(20),
});

export const instagramController = {
  async dialogs(_req: Request, res: Response) {
    res.json({ data: await instagramService.dialogs() });
  },

  async unreadCount(_req: Request, res: Response) {
    res.json({ data: { count: await instagramService.unreadCount() } });
  },

  async dialog(req: Request, res: Response) {
    res.json({ data: await instagramService.dialog(parse(igUserId, req.params.igUserId)) });
  },

  async markRead(req: Request, res: Response) {
    await instagramService.markRead(parse(igUserId, req.params.igUserId));
    res.json({ data: { ok: true } });
  },

  /** «Разобрано»: клиенту ответили в другом месте (позвонили) — пометка «Нужен ответ» снимается */
  async clearWaiting(req: Request, res: Response) {
    await instagramService.clearWaiting(parse(igUserId, req.params.igUserId));
    res.json({ data: { ok: true } });
  },

  async notifications(req: Request, res: Response) {
    res.json({ data: await instagramService.notifications(req.user!.id) });
  },

  async setNotifications(req: Request, res: Response) {
    const { muted } = parse(notificationsSchema, req.body);
    res.json({ data: await instagramService.setNotifications(req.user!.id, muted) });
  },

  async aiSettings(_req: Request, res: Response) {
    res.json({ data: await instagramAiService.settings() });
  },

  async updateAiSettings(req: Request, res: Response) {
    res.json({ data: await instagramAiService.updateSettings(parse(aiSettingsSchema, req.body), req.user!.name) });
  },

  async aiSuggest(req: Request, res: Response) {
    res.json({ data: await instagramAiService.suggest(parse(igUserId, req.params.igUserId)) });
  },

  async aiDismiss(req: Request, res: Response) {
    await instagramAiService.dismissDraft(parse(igUserId, req.params.igUserId));
    res.json({ data: { ok: true } });
  },

  async aiBooking(req: Request, res: Response) {
    res.json({ data: await instagramAiService.createDraftBooking(parse(igUserId, req.params.igUserId)) });
  },

  async aiPaused(req: Request, res: Response) {
    const { paused } = parse(pausedSchema, req.body);
    await instagramAiService.setPaused(parse(igUserId, req.params.igUserId), paused);
    res.json({ data: { ok: true } });
  },

  // ─── Раздел «Нейросеть»: вопросы на разбор и прайс стёкол ───

  async aiQuestions(req: Request, res: Response) {
    const { status } = parse(questionsQuery, req.query);
    res.json({ data: await aiKnowledgeService.questions(status) });
  },

  async aiQuestionsCount(_req: Request, res: Response) {
    res.json({ data: { count: await aiKnowledgeService.openCount() } });
  },

  /** «На разбор» в диалоге: менеджер отправляет переписку для обучения нейросети */
  async aiToReview(req: Request, res: Response) {
    const { note } = parse(toReviewSchema, req.body);
    const id = parse(igUserId, req.params.igUserId);
    res.json({ data: await aiKnowledgeService.add(id, 'MANUAL', note || 'Диалог на разбор', req.user!.name) });
  },

  async aiQuestionUpdate(req: Request, res: Response) {
    res.json({
      data: await aiKnowledgeService.update(parse(questionId, req.params.id), parse(questionUpdateSchema, req.body), req.user!.name),
    });
  },

  async aiQuestionToKnowledge(req: Request, res: Response) {
    const { text } = parse(knowledgeSchema, req.body);
    res.json({ data: await aiKnowledgeService.toKnowledge(parse(questionId, req.params.id), text, req.user!.name) });
  },

  async aiQuestionRemove(req: Request, res: Response) {
    await aiKnowledgeService.remove(parse(questionId, req.params.id));
    res.json({ data: { ok: true } });
  },

  async aiGlass(_req: Request, res: Response) {
    res.json({ data: await aiKnowledgeService.glass() });
  },

  async aiGlassReplace(req: Request, res: Response) {
    const { text } = parse(glassSchema, req.body);
    res.json({ data: await aiKnowledgeService.replaceGlass(text, req.user!.name) });
  },

  async aiGlassMarkup(req: Request, res: Response) {
    const { markupUsd } = parse(markupSchema, req.body);
    res.json({ data: await aiKnowledgeService.setGlassMarkup(markupUsd) });
  },

  async send(req: Request, res: Response) {
    const { text } = parse(sendSchema, req.body);
    res.json({ data: await instagramService.send(parse(igUserId, req.params.igUserId), text, req.user!) });
  },

  /** Отложенная часть черновика: ждёт на сервере, чтобы уйти, даже если менеджер закрыл диалог */
  async delayedSchedule(req: Request, res: Response) {
    const { parts, afterId } = parse(delayedSchema, req.body);
    res.json({ data: await draftDelayedService.schedule(parse(igUserId, req.params.igUserId), parts, afterId, req.user!.name) });
  },

  async delayedSendNow(req: Request, res: Response) {
    await draftDelayedService.sendNow(parse(igUserId, req.params.igUserId));
    res.json({ data: { ok: true } });
  },

  async delayedCancel(req: Request, res: Response) {
    await draftDelayedService.cancel(parse(igUserId, req.params.igUserId));
    res.json({ data: { ok: true } });
  },

  /** Поток событий для открытых страниц: изменился диалог — страница перечитывает его сразу */
  events(req: Request, res: Response) {
    liveEvents.stream(req, res);
  },

  // ─── Быстрые ответы ───

  async quickReplies(_req: Request, res: Response) {
    res.json({ data: await instagramQuickRepliesService.list() });
  },

  async quickReplyCreate(req: Request, res: Response) {
    res.json({ data: await instagramQuickRepliesService.create(parse(quickReplySchema, req.body), req.user!.name) });
  },

  async quickReplyUpdate(req: Request, res: Response) {
    res.json({ data: await instagramQuickRepliesService.update(parse(quickReplyId, req.params.id), parse(quickReplySchema, req.body)) });
  },

  async quickReplyRemove(req: Request, res: Response) {
    await instagramQuickRepliesService.remove(parse(quickReplyId, req.params.id));
    res.json({ data: { ok: true } });
  },
};

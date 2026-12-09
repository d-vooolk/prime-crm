import { Request, Response } from 'express';
import { z } from 'zod';
import { instagramService } from '../services/instagram.service';
import { instagramAiService } from '../services/instagramAi.service';
import { IG_MESSAGE_MAX } from '../services/instagram.logic';
import { parse } from '../middleware/validate';

/** Instagram-scoped id собеседника — число строкой */
const igUserId = z.string().trim().regex(/^\d{1,40}$/, 'Некорректный собеседник');
const aiSettingsSchema = z.object({
  mode: z.enum(['OFF', 'DRAFT', 'AUTO']),
  model: z.string().trim().min(1).max(100),
  instructions: z.string().max(20_000),
  biledPrice: z.number().positive().max(100_000),
  ownModulesPrice: z.number().positive().max(100_000),
  inspectionStations: z.string().max(2000),
});
const pausedSchema = z.object({ paused: z.boolean() });
const notificationsSchema = z.object({ muted: z.boolean() });
const sendSchema = z.object({
  text: z.string().trim().min(1, 'Пустое сообщение').max(IG_MESSAGE_MAX, `Не больше ${IG_MESSAGE_MAX} знаков`),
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

  async send(req: Request, res: Response) {
    const { text } = parse(sendSchema, req.body);
    res.json({ data: await instagramService.send(parse(igUserId, req.params.igUserId), text, req.user!) });
  },
};

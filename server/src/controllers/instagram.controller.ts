import { Request, Response } from 'express';
import { z } from 'zod';
import { instagramService } from '../services/instagram.service';
import { IG_MESSAGE_MAX } from '../services/instagram.logic';
import { parse } from '../middleware/validate';

/** Instagram-scoped id собеседника — число строкой */
const igUserId = z.string().trim().regex(/^\d{1,40}$/, 'Некорректный собеседник');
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

  async send(req: Request, res: Response) {
    const { text } = parse(sendSchema, req.body);
    res.json({ data: await instagramService.send(parse(igUserId, req.params.igUserId), text, req.user!) });
  },
};

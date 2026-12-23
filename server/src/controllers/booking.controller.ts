import { Request, Response } from 'express';
import { z } from 'zod';
import { bookingService } from '../services/booking.service';
import { telephonyService } from '../services/telephony.service';
import { logger } from '../utils/logger';
import { CLOSED_DAY_RE } from '../services/booking.logic';
import { parse, optionalText, id, positiveMoney } from '../middleware/validate';

const listSchema = z.object({ status: z.enum(['pending', 'handled']).default('pending') });
const loadSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Некорректная дата').optional(),
  days: z.coerce.number().int().min(1).max(62).default(14),
});
const settingsSchema = z.object({
  dailyLimit: positiveMoney('Лимит дня должен быть больше нуля').optional(),
  closedDays: z.array(z.string().regex(CLOSED_DAY_RE, 'Некорректная дата')).max(200).transform(list => [...new Set(list)].sort()).optional(),
});
const rejectSchema = z.object({ reason: optionalText(1000) });
const recordSchema = z.object({ recordId: id });

export const bookingController = {
  async list(req: Request, res: Response) {
    const { status } = parse(listSchema, req.query);
    res.json({ data: await bookingService.list(status) });
  },

  async pendingCount(_req: Request, res: Response) {
    res.json({ data: { count: await bookingService.pendingCount() } });
  },

  async reject(req: Request, res: Response) {
    const { reason } = parse(rejectSchema, req.body);
    res.json({ data: await bookingService.reject(parse(id, req.params.id), reason, req.user!) });
  },

  async attachRecord(req: Request, res: Response) {
    const { recordId } = parse(recordSchema, req.body);
    res.json({ data: await bookingService.attachRecord(parse(id, req.params.id), recordId, req.user!) });
  },

  async dayLoads(req: Request, res: Response) {
    const { from, days } = parse(loadSchema, req.query);
    res.json({ data: await bookingService.dayLoads(from, days) });
  },

  async getSettings(_req: Request, res: Response) {
    res.json({ data: await bookingService.getSettings() });
  },

  async updateSettings(req: Request, res: Response) {
    const data = parse(settingsSchema, req.body);
    res.json({ data: await bookingService.updateSettings(data) });
    // Нерабочие дни — и в график номеров виртуальной АТС, если она включена
    if (data.closedDays) telephonyService.syncClosedDays().catch(err => logger.warn('АТС: нерабочие дни не обновились', { err }));
  },
};

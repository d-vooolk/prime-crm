import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { callAnalysisService } from '../services/callAnalysis.service';
import { normalizeCallPhone, normalizeCallStatus, normalizeDomain, parsePbxTime, isSafeRecordUrl } from '../services/telephony.logic';
import { telephonyService } from '../services/telephony.service';
import { id, nullableText, optionalText, parse, requiredText } from '../middleware/validate';
import { logger } from '../utils/logger';
import { parseDay } from '../utils/date';
import { ROLES } from '../utils/roles';

const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  domain: z.string().trim().max(300).optional().transform((v, ctx) => {
    if (!v) return v;
    const domain = normalizeDomain(v);
    if (!domain) { ctx.addIssue({ code: 'custom', message: 'Некорректный адрес АТС' }); return z.NEVER; }
    return domain;
  }),
  // Пустое поле — ключ не меняется
  apiKey: optionalText(300),
  recordingsRole: z.enum([ROLES.CREATOR, ROLES.DIRECTOR, ROLES.MANAGER]).optional(),
  incomingPush: z.boolean().optional(),
  routeToReceptionist: z.boolean().optional(),
  aiEnabled: z.boolean().optional(),
});
const nullableId = z.string().trim().max(100).nullable().transform(v => v || null);
const directorySchema = z.object({
  staff: z.array(z.object({ id, pbxLogin: nullableId })).max(500),
  numbers: z.array(z.object({
    telnum: z.string().regex(/^\d{3,20}$/, 'Некорректный номер'), name: nullableText(100), clientSourceId: nullableId, closedDayRouteId: nullableId,
  })).max(200),
});
const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
  type: z.enum(['all', 'in', 'out', 'missed']).default('all'),
  search: optionalText(100),
  phone: optionalText(50),
});
const phoneSchema = z.object({ phone: requiredText(50, 'Нет номера') });
const handleSchema = z.object({ phone: z.string().regex(/^\d{7,20}$/, 'Некорректный номер'), until: z.coerce.date() });
const blockSchema = phoneSchema.extend({ comment: optionalText(200) });
const unblockSchema = z.object({ telnum: z.string().regex(/^\d{1,20}\*?$/, 'Некорректный номер') });
const onSchema = z.object({ on: z.boolean() });
const mutedSchema = z.object({ muted: z.boolean() });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Некорректная дата');
const periodSchema = z.object({ from: day, to: day });

// ─── Запросы от АТС ─────────────────────────────────

const text = z.preprocess(v => (v === '' || v === null ? undefined : v), z.coerce.string().max(1000).optional());
const num = z.preprocess(v => (v === '' || v === null ? undefined : v), z.coerce.number().finite().optional());
const base = { callid: z.coerce.string().min(1).max(200), phone: text };
const direction = z.string().transform(v => (v.toLowerCase() === 'out' ? 'OUT' as const : 'IN' as const));

const webhookSchema = z.discriminatedUnion('cmd', [
  z.object({
    cmd: z.literal('event'), ...base,
    type: z.enum(['INCOMING', 'ACCEPTED', 'COMPLETED', 'CANCELLED', 'OUTGOING', 'TRANSFERRED']),
    user: text, diversion: text, direction: direction.optional(),
  }),
  z.object({
    cmd: z.literal('history'), ...base,
    type: direction, status: text, user: text, diversion: text, start: text, duration: num, wait: num,
    link: text, rating: num, groupRealName: text, calltracking_campaign_name: text,
  }),
  z.object({ cmd: z.literal('contact'), ...base }),
  z.object({ cmd: z.literal('rating'), ...base, rating: z.coerce.number().int().min(0).max(100) }),
]);

export const telephonyController = {
  /** Ключ уже проверен (routes/integrations.routes.ts). Ответ — всегда JSON, как ждёт АТС */
  async webhook(req: Request, res: Response) {
    // АТС выключена в CRM — принимаем и ничего не делаем: после включения историю догонит сверка
    if (!await telephonyService.isEnabled()) { res.json({}); return; }
    await telephonyService.markWebhook();
    const parsed = webhookSchema.safeParse(req.body);
    if (!parsed.success) {
      // Незнакомая команда (webhook о SIP и новые) — не ошибка. Номера клиентов в лог не пишем
      logger.warn('АТС: запрос не разобран', { cmd: String(req.body?.cmd).slice(0, 30), fields: parsed.error.issues.map(i => i.path.join('.')) });
      res.status(400).json({ error: 'Invalid parameters' });
      return;
    }
    const data = parsed.data;
    const phone = normalizeCallPhone(data.phone);
    switch (data.cmd) {
      case 'event':
        telephonyService.onEvent({
          type: data.type, callId: data.callid, phone, user: data.user ?? '',
          pbxNumber: normalizeCallPhone(data.diversion) || null,
          direction: data.type === 'OUTGOING' ? 'OUT' : data.direction ?? 'IN',
        });
        break;
      case 'history':
        await telephonyService.onHistory({
          callId: data.callid, direction: data.type, status: normalizeCallStatus(data.status), phone,
          startedAt: parsePbxTime(data.start) ?? new Date(),
          pbxNumber: normalizeCallPhone(data.diversion) || null,
          userLogin: data.user ?? null, groupName: data.groupRealName ?? null,
          waitSec: Math.max(0, Math.round(data.wait ?? 0)), durationSec: Math.max(0, Math.round(data.duration ?? 0)),
          recordUrl: data.link && isSafeRecordUrl(data.link) ? data.link : null,
          rating: data.rating ? Math.round(data.rating) : null,
          campaign: data.calltracking_campaign_name ?? null,
        });
        break;
      case 'rating':
        await telephonyService.onRating(data.callid, data.rating);
        break;
      case 'contact':
        res.json(await telephonyService.contact(data.phone ?? ''));
        return;
    }
    res.json({});
  },

  /** Раздела нет, пока АТС выключена, — 404, как в облегчённом режиме */
  async requireEnabled(_req: Request, res: Response, next: NextFunction) {
    if (!await telephonyService.isEnabled()) { res.status(404).json({ message: 'Виртуальная АТС выключена' }); return; }
    next();
  },

  async settings(_req: Request, res: Response) {
    res.json({ data: await telephonyService.settings() });
  },
  async updateSettings(req: Request, res: Response) {
    res.json({ data: await telephonyService.updateSettings(parse(settingsSchema, req.body)) });
  },
  async resetToken(_req: Request, res: Response) {
    res.json({ data: await telephonyService.resetToken() });
  },
  async directory(_req: Request, res: Response) {
    res.json({ data: await telephonyService.directory() });
  },
  async saveDirectory(req: Request, res: Response) {
    await telephonyService.saveDirectory(parse(directorySchema, req.body));
    res.json({ data: true });
  },

  async active(req: Request, res: Response) {
    res.json({ data: await telephonyService.active(req.user!) });
  },
  async list(req: Request, res: Response) {
    res.json(await telephonyService.list(parse(listSchema, req.query), req.user!));
  },
  async callbacks(_req: Request, res: Response) {
    res.json({ data: await telephonyService.callbacks() });
  },
  async callbacksCount(_req: Request, res: Response) {
    res.json({ data: { count: await telephonyService.callbacksCount() } });
  },
  async handle(req: Request, res: Response) {
    const { phone, until } = parse(handleSchema, req.body);
    await telephonyService.handle(phone, until, req.user!);
    res.json({ data: true });
  },
  async makeCall(req: Request, res: Response) {
    await telephonyService.makeCall(parse(phoneSchema, req.body).phone, req.user!);
    res.json({ data: true });
  },
  async recording(req: Request, res: Response) {
    const { data, type } = await telephonyService.recording(parse(id, req.params.id), req.user!);
    res.set({ 'Content-Type': type, 'Cache-Control': 'no-store' }).send(data);
  },
  async analyze(req: Request, res: Response) {
    await callAnalysisService.start(parse(id, req.params.id), req.user!);
    res.status(202).json({ data: true });
  },
  async analytics(req: Request, res: Response) {
    const { from, to } = parse(periodSchema, req.query);
    res.json({ data: await telephonyService.analytics(parseDay(from), parseDay(to)) });
  },
  async myLine(req: Request, res: Response) {
    res.json({ data: await telephonyService.myLine(req.user!) });
  },
  async setReceiving(req: Request, res: Response) {
    await telephonyService.setReceiving(parse(onSchema, req.body).on, req.user!);
    res.json({ data: true });
  },
  async setNotifications(req: Request, res: Response) {
    res.json({ data: await telephonyService.setNotifications(req.user!.id, parse(mutedSchema, req.body).muted) });
  },
  async blacklist(_req: Request, res: Response) {
    res.json({ data: await telephonyService.blacklist() });
  },
  async block(req: Request, res: Response) {
    const { phone, comment } = parse(blockSchema, req.body);
    await telephonyService.block(phone, comment ?? `CRM, ${req.user!.name}`);
    res.json({ data: true });
  },
  async unblock(req: Request, res: Response) {
    await telephonyService.unblock(parse(unblockSchema, req.query).telnum);
    res.json({ data: true });
  },
};

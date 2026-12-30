import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { vdfOrdersController } from '../controllers/vdfOrders.controller';
import { vdfCapitalController } from '../controllers/vdfCapital.controller';
import { siteLeadsController } from '../controllers/siteLeads.controller';
import { wikiVdfController } from '../controllers/wikiVdf.controller';
import { mediaUpload } from '../utils/mediaUpload';
import { WIKI_MEDIA_DIR } from '../utils/uploads';
import { panicService } from '../services/panic.service';
import { AppError } from '../middleware/errorHandler';
import { env } from '../config/env';
import { hiddenInLiteMode } from '../utils/liteMode';
import { logger } from '../utils/logger';
import { parseWebhook, verifySignature } from '../services/instagram.logic';
import { instagramService } from '../services/instagram.service';
import { telephonyController } from '../controllers/telephony.controller';
import { telephonyService } from '../services/telephony.service';

const router = Router();

/** Сравнение за постоянное время — по времени ответа ключ не подобрать */
function safeEqual(a: string, b: string) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Вход для других наших сайтов. Пользователя здесь нет — запрос подписан общим ключом
 * из .env обеих сторон. Ключ не задан — приём выключен целиком.
 */
function requireIntegrationKey(key: () => string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const expected = key();
    if (!expected) {
      next(new AppError('Приём выключен', 503));
      return;
    }
    const given = req.get('x-integration-key') ?? '';
    if (!safeEqual(given, expected)) {
      next(new AppError('Неверный ключ', 401));
      return;
    }
    next();
  };
}

// Магазин vdf.by: заказы сотрудников для вкладки «VDF» в бухгалтерии
const vdfKey = requireIntegrationKey(() => env.vdfIntegrationKey);
// В облегчённом режиме (после тревожной кнопки) раздела VDF нет — заказы не принимаются
router.post('/vdf/orders', vdfKey, hiddenInLiteMode, vdfOrdersController.receive);
// Оплаченные и отменённые заказы — для бухгалтерии магазина
router.get('/vdf/states', vdfKey, hiddenInLiteMode, vdfOrdersController.states);
// Заявки на установку — в раздел «Заявки» с пометкой VDF
router.post('/vdf/leads', vdfKey, hiddenInLiteMode, siteLeadsController.receiveVdf);
// Валюта, полученная магазином по долгу, — в капитал (в облегчённом режиме капитала нет)
router.post('/vdf/capital', vdfKey, hiddenInLiteMode, vdfCapitalController.receive);
router.delete('/vdf/capital/:ref', vdfKey, hiddenInLiteMode, vdfCapitalController.revoke);
// Вики для оптовиков vdf.by (личный кабинет магазина): просмотр и предложения на проверку.
// Покупателя магазин передаёт в заголовках x-vdf-customer-*; в облегчённом режиме вики нет
const vdfWiki = [vdfKey, hiddenInLiteMode];
const uploadWikiMedia = mediaUpload({ dir: WIKI_MEDIA_DIR, maxPhotoMb: 40, maxVideoMb: 300 });
router.get('/vdf/wiki/entries', vdfWiki, wikiVdfController.entries);
router.get('/vdf/wiki/sections', vdfWiki, wikiVdfController.sections);
router.get('/vdf/wiki/entry', vdfWiki, wikiVdfController.entry);
router.get('/vdf/wiki/proposals', vdfWiki, wikiVdfController.proposals);
router.get('/vdf/wiki/stats', vdfWiki, wikiVdfController.stats);
router.get('/vdf/wiki/contributors', vdfWiki, wikiVdfController.contributors);
router.put('/vdf/wiki/proposal/text', vdfWiki, wikiVdfController.saveText);
router.post('/vdf/wiki/proposal/media', vdfWiki, uploadWikiMedia, wikiVdfController.uploadMedia);
router.delete('/vdf/wiki/proposal/media/:id', vdfWiki, wikiVdfController.removeMedia);
router.post('/vdf/wiki/proposal/products', vdfWiki, wikiVdfController.addProduct);
router.delete('/vdf/wiki/proposal/products/:id', vdfWiki, wikiVdfController.removeProduct);
router.post('/vdf/wiki/proposal/:id/submit', vdfWiki, wikiVdfController.submit);
router.delete('/vdf/wiki/proposal/:id', vdfWiki, wikiVdfController.discard);

// «Протокол AID» из магазина: тот же общий ключ и тот же PIN запускают протокол здесь
router.post('/panic', vdfKey, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    const done = await panicService.trigger(pin, { name: 'интеграция VDF' }, { propagate: false });
    res.json(done ? { data: [], done: true } : { data: [] });
  } catch (error) {
    next(error);
  }
});

// Сайт prime-auto.by: заявки из формы — в раздел «Заявки»
router.post('/site/leads', requireIntegrationKey(() => env.siteLeadsKey), siteLeadsController.receive);

// Instagram Direct. GET — проверка адреса при настройке вебхука в приложении Meta: отвечаем
// hub.challenge, если проверочное слово совпало. Без INSTAGRAM_VERIFY_TOKEN приём выключен
router.get('/instagram/webhook', (req: Request, res: Response) => {
  const expected = env.instagramVerifyToken;
  const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
  const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';
  if (!expected || req.query['hub.mode'] !== 'subscribe' || !safeEqual(token, expected)) {
    logger.warn('instagram: проверка вебхука не прошла');
    res.sendStatus(403);
    return;
  }
  res.type('text/plain').send(challenge);
});

// POST — новые сообщения. Тело сырое (index.ts): подпись X-Hub-Signature-256 считается по нему.
// Отвечаем 200 сразу после проверки подписи — иначе Meta повторяет доставку и может отключить вебхук
router.post('/instagram/webhook', (req: Request, res: Response) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!verifySignature(raw, req.get('x-hub-signature-256'), env.instagramAppSecrets)) {
    logger.warn('instagram: подпись вебхука не сошлась', { hasSecrets: env.instagramAppSecrets.length > 0 });
    res.sendStatus(401);
    return;
  }
  res.sendStatus(200);
  let body: unknown;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    logger.warn('instagram: тело вебхука — не JSON');
    return;
  }
  const events = parseWebhook(body);
  if (!events.length) {
    // Только форма тела, без текста: видно, что Meta прислала (прочитано, реакции, комментарии)
    const root = body as { object?: unknown; entry?: Record<string, unknown>[] } | null;
    const entry = Array.isArray(root?.entry) ? root.entry[0] : undefined;
    logger.info('instagram: в вебхуке нет сообщений', {
      object: root?.object,
      entryKeys: entry ? Object.keys(entry) : [],
      fields: Array.isArray(entry?.changes) ? (entry.changes as { field?: unknown }[]).map(c => c?.field) : undefined,
    });
    return;
  }
  instagramService.saveEvents(events)
    .catch(err => logger.error('instagram: не удалось сохранить сообщения', { err }));
});

// Виртуальная АТС МТС: события звонков, история, имя клиента и оценка. Ключ АТС передаёт в теле
// (crm_token) — его создаёт CRM и показывает в Настройках → «Виртуальная АТС»
router.post('/mts/webhook', hiddenInLiteMode, async (req: Request, res: Response) => {
  const expected = await telephonyService.crmToken();
  const given = typeof req.body?.crm_token === 'string' ? req.body.crm_token : '';
  if (!expected || !safeEqual(given, expected)) {
    logger.warn('АТС: неверный ключ в запросе');
    res.status(401).json({ error: 'Invalid token' });
    return;
  }
  await telephonyController.webhook(req, res);
});

export default router;

import dotenv from 'dotenv';
import path from 'path';

dotenv.config({
  path: path.resolve(__dirname, '..', `.env.${process.env.NODE_ENV || 'development'}`),
});

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import crypto from 'crypto';
import apiRouter from './routes/index';
import publicPageRouter from './routes/publicPage.routes';
import { errorHandler } from './middleware/errorHandler';
import { smsService } from './services/sms.service';
import { syncCarCatalogIfNeeded } from './bootstrap/carCatalog';
import { importLegacyWikiIfPresent } from './bootstrap/wikiLegacyImport';
import { importLegacyVisitsIfPresent } from './bootstrap/legacyVisitsImport';
import { generateMissingWikiVariants } from './bootstrap/wikiImageVariants';
import { linkFounderSalariesToCash } from './bootstrap/founderSalaryLinks';
import { backfillServicemanPerformers } from './bootstrap/servicemanPerformers';
import { seedExpenseCategoriesIfEmpty } from './bootstrap/expenseCategories';
import { recordMediaService } from './services/recordMedia.service';
import { sendDueNoteReminders } from './services/noteReminders';
import { UPLOADS_DIR, ensureUploadDirs, isMailAttachmentPath } from './utils/uploads';
import { mailService } from './services/mail.service';
import { instagramAiService } from './services/instagramAi.service';
import { telephonyService } from './services/telephony.service';
import { callAnalysisService } from './services/callAnalysis.service';
import { draftDelayedService } from './services/draftDelayed.service';
import { resumePanicUploads } from './services/panic.service';
import { assertEnv, env } from './config/env';
import { prisma } from './prisma/client';
import { isLiteMode } from './utils/liteMode';
import { logger } from './utils/logger';
import { requestContext } from './utils/requestContext';

assertEnv();

const app = express();

// Сервер слушает только 127.0.0.1 за nginx — IP клиента берём из X-Forwarded-For
// (нужно ограничению попыток входа). Доверяем только локальным и docker-адресам.
app.set('trust proxy', 'loopback, linklocal, uniquelocal');

app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
// Заявка с сайта несёт до трёх фото в base64 — ей лимит больше (уже разобранное тело общий парсер пропустит)
app.use('/api/integrations/site', express.json({ limit: '12mb' }));
// Вебхук Instagram подписан по сырому телу — разбираем его сами после проверки подписи
app.use('/api/integrations/instagram', express.raw({ type: '*/*', limit: '2mb' }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Контекст запроса (id, пользователь) для логов и журнала изменений + лог каждого запроса к API
app.use((req, res, next) => {
  const requestId = crypto.randomBytes(6).toString('hex');
  const started = Date.now();
  requestContext.run({ requestId }, () => {
    res.on('finish', () => {
      if (req.path.startsWith('/api/uploads') || req.path === '/health') return;
      const fields = { method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ms: Date.now() - started };
      if (res.statusCode >= 500) logger.error('request', fields);
      else if (res.statusCode >= 400) logger.warn('request', fields);
      else logger.info('request', fields);
    });
    next();
  });
});

ensureUploadDirs();
// Загруженные файлы (фото и видео вики и записей). Имена случайные, поэтому раздаются без
// авторизации — иначе <img>/<video> не смогли бы их показать. Файлы никогда не перезаписываются,
// браузер может кешировать их год. Песочница CSP и nosniff: даже если под видом фото
// загрузили бы HTML или SVG со скриптом, браузер его не выполнит.
app.use('/api/uploads', (req, res, next) => {
  // Вложения писем — только через /api/mail/attachments с входом
  if (isMailAttachmentPath(req.path)) { res.status(404).end(); return; }
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(UPLOADS_DIR, { maxAge: '365d', immutable: true, index: false, dotfiles: 'deny' }));

// Проверка живости вместе с базой: healthcheck docker перезапустит сервер, если база недоступна
app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok' });
  } catch (err) {
    logger.error('health: база недоступна', { err });
    res.status(503).json({ status: 'db_unavailable' });
  }
});
app.use('/api', apiRouter);
// Страница записи для клиента (zapis.prime-auto.by/<код>) — без входа
app.use('/zapis', publicPageRouter);

app.use(errorHandler);

/** Звонки: сверка истории с АТС, затем разбор новых разговоров (если включён) */
async function syncTelephony() {
  try {
    await telephonyService.sync();
  } finally {
    await callAnalysisService.runPending();
  }
}

/** Фоновая задача: ошибка пишется в лог, но не роняет процесс */
async function runSafely(name: string, task: () => Promise<unknown>) {
  try {
    await task();
  } catch (err) {
    logger.error(`Фоновая задача «${name}» завершилась с ошибкой`, { err });
  }
}

app.listen(env.port, async () => {
  logger.info(`Server running on http://localhost:${env.port}`);
  if (!env.panicPublicKey || !env.panicPinHash) {
    logger.warn('Тревожная кнопка не настроена: задайте PANIC_PUBLIC_KEY и PANIC_PIN_HASH (.deploy/README-panic.md)');
  }
  // Справочник авто наполняется здесь, а не в deploy.sh: в прод-образе нет
  // ts-node, поэтому запустить скрипт из scripts/ внутри контейнера нельзя.
  await runSafely('справочник авто', syncCarCatalogIfNeeded);
  // Облегчённый режим (после тревожной кнопки): вики, визиты старой программы и категории
  // расходов не возвращаются при перезапуске
  const lite = await isLiteMode().catch(() => false);
  if (!lite) {
    // После справочника: импорт сверяет карточки старой вики с марками и поколениями
    await runSafely('импорт старой вики', importLegacyWikiIfPresent);
    // Тоже после справочника: названия авто из старых заявок сопоставляются с марками и моделями
    await runSafely('визиты из старой программы', importLegacyVisitsIfPresent);
    // Сжатие старых фото вики — в фоне и по одному, старт не ждёт
    void runSafely('сжатие фото вики', generateMissingWikiVariants);
    await runSafely('привязка ЗП учредителей', linkFounderSalariesToCash);
  }
  if (lite) void runSafely('шифрование файлов после тревожной кнопки', resumePanicUploads);
  await runSafely('исполнители работ', backfillServicemanPerformers);
  if (!lite) await runSafely('категории расходов', seedExpenseCategoriesIfEmpty);
  void runSafely('очистка старых медиа записей', () => recordMediaService.deleteExpired());
  // Сжатие фото/видео записей, загруженных раньше, и видео, прерванных перезапуском, — в фоне
  void runSafely('сжатие медиа записей', () => recordMediaService.resumeOptimization());
  // Приём почты по IMAP: держит соединение и сам переподключается
  mailService.start();
  // Ответы бота в Instagram, которые прервал перезапуск
  void runSafely('ответы нейросети после перезапуска', () => instagramAiService.recover());
  void runSafely('отложенные части черновиков', () => draftDelayedService.recover());
  void runSafely('баланс sms.by', () => smsService.runBalanceCheck());
  void runSafely('история звонков', async () => {
    await callAnalysisService.recover();
    await syncTelephony();
  });
  void runSafely('нерабочие дни в АТС', () => telephonyService.syncClosedDays());
});

// Проверка напоминаний каждые 5 минут
setInterval(() => void runSafely('SMS-напоминания', () => smsService.runReminderCheck()), 5 * 60 * 1000);
// Запрос отзыва через 15 минут после закрытия сделки — проверка каждую минуту
setInterval(() => void runSafely('SMS-запросы отзыва', () => smsService.runReviewRequestCheck()), 60 * 1000);
// Баланс sms.by: заканчивается — SMS создателям, раз в час
setInterval(() => void runSafely('баланс sms.by', () => smsService.runBalanceCheck()), 60 * 60 * 1000);
// Напоминания заметок пушем — проверка каждую минуту
setInterval(() => void runSafely('напоминания заметок', () => sendDueNoteReminders()), 60 * 1000);
// Виртуальная АТС: звонки, которые не дошли вебхуком, — каждые 10 минут; нерабочие дни — раз в сутки
setInterval(() => void runSafely('история звонков', syncTelephony), 10 * 60 * 1000);
setInterval(() => void runSafely('нерабочие дни в АТС', () => telephonyService.syncClosedDays()), 24 * 60 * 60 * 1000);
// Фото и видео записей хранятся год — раз в сутки удаляем просроченные
setInterval(() => void runSafely('очистка старых медиа записей', () => recordMediaService.deleteExpired()), 24 * 60 * 60 * 1000);

process.on('unhandledRejection', (reason) => logger.error('unhandledRejection', { err: reason }));
process.on('uncaughtException', (err) => {
  logger.error('uncaughtException', { err });
  process.exit(1);
});

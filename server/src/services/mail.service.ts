import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import { simpleParser, type ParsedMail, type AddressObject } from 'mailparser';
import type { MailRuleAction } from '@prisma/client';
import { prisma } from '../prisma/client';
import { env, type MailAccountConfig } from '../config/env';
import { logger } from '../utils/logger';
import { AppError } from '../middleware/errorHandler';
import { MAIL_ATTACHMENTS_DIR } from '../utils/uploads';
import {
  applyMailRules, matchMailRule, clip, isViewableType, makePreview, pickNewUids, replyReferences, replyToAddress, safeContentType, stripNul, textToHtml,
  type MailRuleMatch,
} from '../utils/mail';
import { pushService, pushInBackground } from './push.service';

/**
 * Приём почты из ящиков компании по IMAP (только «Входящие», только чтение) и отправка по SMTP.
 * Ящики — env.mailAccounts (MAIL_*, MAIL2_*); письма каждого помечены его адресом (MailMessage.account).
 *
 * У каждого ящика своё постоянное соединение: сервер почты сам сообщает о новом письме (IDLE), и оно
 * появляется в CRM через несколько секунд. Обрыв — переподключение через минуту; раз в
 * 5 минут контрольная проверка на случай, если уведомление потерялось. Почту видит только создатель.
 * Письма в ящике не помечаются прочитанными и не удаляются: «прочитано» и удаление — только в CRM.
 */

const MAILBOX = 'INBOX';
/** Первый запуск или сменился UIDVALIDITY — забираем письма за последние дни, не весь ящик */
const INITIAL_DAYS = 30;
/** Не больше стольких писем за одну синхронизацию (остальные — в следующую) */
const BATCH_LIMIT = 200;
/** Письма больше этого не скачиваем целиком — в CRM будет заголовок и пометка */
const MAX_MESSAGE_BYTES = 40 * 1024 * 1024;
/** HTML с вшитыми картинками бывает огромным — больше этого показываем только текст */
const MAX_HTML_CHARS = 5 * 1024 * 1024;
const RECONNECT_MS = 60 * 1000;
const CHECK_MS = 5 * 60 * 1000;

/** Соединение и состояние одного ящика */
class MailAccount {
  client: ImapFlow | null = null;
  connecting = false;
  reconnectTimer: NodeJS.Timeout | null = null;
  syncChain: Promise<void> = Promise.resolve();
  lastError: string | null = null;
  lastSyncAt: Date | null = null;

  constructor(readonly config: MailAccountConfig) {}

  get user() { return this.config.user; }

  newConnection(extra: { disableAutoIdle?: boolean } = {}) {
    return new ImapFlow({
      host: this.config.host,
      port: this.config.port,
      secure: true,
      auth: { user: this.config.user, pass: this.config.password },
      logger: false,
      ...extra,
    });
  }

  scheduleReconnect() {
    this.client = null;
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, RECONNECT_MS);
  }

  async connect() {
    if (this.connecting || this.client) return;
    this.connecting = true;
    const imap = this.newConnection();
    imap.on('error', (err: Error) => {
      this.lastError = err.message;
      logger.warn('Почта: ошибка соединения', { user: this.user, err: err.message });
    });
    imap.on('close', () => {
      if (this.client === imap) this.scheduleReconnect();
    });
    // Пришло новое письмо — сервер сообщает об этом, пока соединение простаивает (IDLE)
    imap.on('exists', () => { void this.requestSync(); });

    try {
      await imap.connect();
      await imap.mailboxOpen(MAILBOX, { readOnly: true });
      this.client = imap;
      this.lastError = null;
      logger.info('Почта: подключено', { user: this.user });
      await this.requestSync();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      logger.warn('Почта: не удалось подключиться', { user: this.user, err: this.lastError });
      await imap.logout().catch(() => imap.close());
      this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
  }

  /** Синхронизации идут строго по очереди: уведомление о письме может прийти посреди предыдущей */
  requestSync(): Promise<void> {
    this.syncChain = this.syncChain.then(() => this.syncInbox()).catch((err) => {
      this.lastError = err instanceof Error ? err.message : String(err);
      logger.error('Почта: ошибка синхронизации', { user: this.user, err });
    });
    return this.syncChain;
  }

  private messageKey(uidValidity: bigint, uid: number) {
    return { account_mailbox_uidValidity_uid: { account: this.user, mailbox: MAILBOX, uidValidity, uid } };
  }

  /** Правила для письма этого ящика: прочитано / в уведомления (utils/mail.ts applyMailRules) */
  private ruleFlags(rules: MailRuleMatch[], head: NewMail, text: string | null) {
    return applyMailRules(rules, { account: this.user, ...head, text });
  }

  /**
   * Одно письмо → база. null — уже было (повторная синхронизация); silent — попало под правило,
   * пуш о нём не нужен
   */
  private async storeMessage(
    imap: ImapFlow, uidValidity: bigint, uid: number, size: number | undefined, fallbackDate: Date, rules: MailRuleMatch[],
  ): Promise<{ head: NewMail; silent: boolean } | null> {
    const exists = await prisma.mailMessage.findUnique({ where: this.messageKey(uidValidity, uid), select: { id: true } });
    if (exists) return null;

    if (size && size > MAX_MESSAGE_BYTES) {
      const meta = await imap.fetchOne(String(uid), { envelope: true }, { uid: true });
      const env0 = meta ? meta.envelope : undefined;
      const text = `Письмо больше ${MAX_MESSAGE_BYTES / 1024 / 1024} МБ — откройте его в почте ${this.user}.`;
      const head: NewMail = {
        fromName: clip(env0?.from?.[0]?.name, 300),
        fromAddress: clip(env0?.from?.[0]?.address, 300),
        subject: clip(env0?.subject, 1000),
      };
      const flags = this.ruleFlags(rules, head, text);
      await prisma.mailMessage.create({
        data: {
          account: this.user, mailbox: MAILBOX, uidValidity, uid,
          messageId: clip(env0?.messageId, 500),
          ...head,
          ...flags,
          date: env0?.date ? new Date(env0.date) : fallbackDate,
          text, preview: text,
        },
      });
      return { head, silent: !!flags };
    }

    const msg = await imap.fetchOne(String(uid), { source: true }, { uid: true });
    if (!msg || !msg.source) return null;
    const parsed = await simpleParser(msg.source);
    const html = typeof parsed.html === 'string' && parsed.html.length <= MAX_HTML_CHARS ? stripNul(parsed.html) : null;
    const from = firstAddress(parsed.from);
    const head: NewMail = { fromName: from.name, fromAddress: from.address, subject: clip(parsed.subject, 1000) };
    const text = parsed.text ? stripNul(parsed.text) : null;
    const flags = this.ruleFlags(rules, head, text);
    const attachments = await saveAttachments(parsed);

    try {
      await prisma.mailMessage.create({
        data: {
          account: this.user, mailbox: MAILBOX, uidValidity, uid,
          messageId: clip(parsed.messageId, 500),
          ...head,
          ...flags,
          replyTo: replyToAddress((parsed.replyTo?.value ?? []).map(v => v.address), from.address),
          to: addressText(parsed.to),
          date: parsed.date && !Number.isNaN(parsed.date.getTime()) ? parsed.date : fallbackDate,
          text,
          html,
          preview: makePreview(text),
          attachments: { create: attachments },
        },
      });
    } catch (err) {
      // Файлы без строки в базе никому не нужны
      await Promise.all(attachments.map(a => fs.promises.unlink(path.join(MAIL_ATTACHMENTS_DIR, a.filename)).catch(() => undefined)));
      throw err;
    }
    return { head, silent: !!flags };
  }

  /**
   * Письмо не разобралось и со второй попытки — вместо него пометка, и приём идёт дальше: иначе одно
   * битое письмо остановило бы весь ящик. Нет связи с ящиком или базой — ошибка, письмо заберём потом
   */
  private async storeOrStub(...args: Parameters<MailAccount['storeMessage']>) {
    const [imap, uidValidity, uid, , fallbackDate] = args;
    try {
      return await this.storeMessage(...args);
    } catch (first) {
      if (!imap.usable) throw first;
      try {
        return await this.storeMessage(...args);
      } catch (err) {
        if (!imap.usable) throw err;
        logger.error('Почта: письмо не разобрано, сохранена пометка', { user: this.user, uid, err });
        const text = `Письмо не удалось открыть в CRM — посмотрите его в почте ${this.user}.`;
        const head: NewMail = { fromName: null, fromAddress: null, subject: 'Письмо не разобрано' };
        await prisma.mailMessage.create({
          data: { account: this.user, mailbox: MAILBOX, uidValidity, uid, ...head, date: fallbackDate, text, preview: text },
        });
        return { head, silent: false };
      }
    }
  }

  private async syncInbox() {
    const imap = this.client;
    if (!imap || !imap.usable) return;
    const lock = await imap.getMailboxLock(MAILBOX, { readOnly: true });
    try {
      const box = imap.mailbox;
      if (!box) return;
      const uidValidity = BigInt(box.uidValidity);
      const state = await prisma.mailSyncState.findUnique({
        where: { account_mailbox: { account: this.user, mailbox: MAILBOX } },
      });
      const fresh = !state || state.uidValidity !== uidValidity;

      let candidates: number[];
      if (fresh) {
        const since = new Date(Date.now() - INITIAL_DAYS * 24 * 60 * 60 * 1000);
        candidates = (await imap.search({ since }, { uid: true })) || [];
      } else {
        // Без раннего выхода по box.uidNext: imapflow не обновляет его по уведомлению о новом
        // письме (EXISTS), и устаревшее значение говорило «новых нет», пока не переподключимся
        candidates = (await imap.search({ uid: `${state.lastUid + 1}:*` }, { uid: true })) || [];
      }
      const lastUid = fresh ? 0 : state.lastUid;
      const uids = pickNewUids(candidates, lastUid, BATCH_LIMIT);
      if (!uids.length) {
        if (fresh) await this.saveState(uidValidity, Math.max(0, (box.uidNext ?? 1) - 1));
        this.synced();
        return;
      }

      // Размеры и даты одним запросом, сами письма — по одному (не держим всё в памяти)
      const meta = await imap.fetchAll(uids.join(','), { uid: true, size: true, internalDate: true }, { uid: true });
      const metaByUid = new Map(meta.map(m => [m.uid, m]));
      const rules = await loadRules(this.user);
      const added: NewMail[] = [];
      let maxUid = lastUid;
      for (const uid of uids) {
        const m = metaByUid.get(uid);
        const fallbackDate = m?.internalDate ? new Date(m.internalDate) : new Date();
        const stored = await this.storeOrStub(imap, uidValidity, uid, m?.size, fallbackDate, rules);
        // Письма под правилом приходят молча
        if (stored && !stored.silent && !fresh) added.push(stored.head);
        maxUid = Math.max(maxUid, uid);
        // Прогресс сохраняется после каждого письма: обрыв посередине не приведёт к повторам
        await this.saveState(uidValidity, maxUid);
      }
      this.synced();
      if (added.length) notifyNewMail(this.user, added);
    } finally {
      lock.release();
    }
  }

  /** Приём прошёл до конца — прежняя ошибка больше не показывается */
  private synced() {
    this.lastSyncAt = new Date();
    this.lastError = null;
  }

  private saveState(uidValidity: bigint, lastUid: number) {
    return prisma.mailSyncState.upsert({
      where: { account_mailbox: { account: this.user, mailbox: MAILBOX } },
      update: { uidValidity, lastUid },
      create: { account: this.user, mailbox: MAILBOX, uidValidity, lastUid },
    });
  }
}

let accounts: MailAccount[] = [];

function findAccount(user: string) {
  const account = accounts.find(a => a.user === user);
  if (!account) throw new AppError('Почтовый ящик не подключён', 400);
  return account;
}

function firstAddress(from: AddressObject | undefined) {
  const v = from?.value?.[0];
  return { name: clip(v?.name, 300), address: clip(v?.address, 300) };
}

function addressText(to: AddressObject | AddressObject[] | undefined): string | null {
  if (!to) return null;
  return clip((Array.isArray(to) ? to : [to]).map(a => a.text).join(', '), 2000);
}

/** Вложения на диск. Встроенные в HTML картинки mailparser уже вшил в html — их не сохраняем */
async function saveAttachments(parsed: ParsedMail) {
  const saved: { filename: string; originalName: string; contentType: string; size: number }[] = [];
  for (const att of parsed.attachments) {
    if (att.related) continue;
    const filename = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.bin`;
    await fs.promises.writeFile(path.join(MAIL_ATTACHMENTS_DIR, filename), att.content);
    saved.push({
      filename,
      originalName: clip(att.filename, 300) || 'вложение',
      contentType: clip(att.contentType, 200) || 'application/octet-stream',
      size: att.size ?? att.content.length,
    });
  }
  return saved;
}

type NewMail = { fromName: string | null; fromAddress: string | null; subject: string | null };

/** Правила для ящика (свои и общие) — один раз на синхронизацию */
function loadRules(user: string): Promise<MailRuleMatch[]> {
  return prisma.mailRule.findMany({
    where: { OR: [{ account: null }, { account: user }] },
    select: { account: true, fromContains: true, subjectContains: true, textContains: true, action: true },
  });
}

export interface MailRuleInput {
  account: string | null;
  fromContains: string | null;
  subjectContains: string | null;
  textContains: string | null;
  action: MailRuleAction;
}

/** Вкладка списка: обычные письма или попавшие под правило «В уведомления» */
export type MailFolder = 'inbox' | 'notifications';

/**
 * Пуш только сотрудникам с ролью «Создатель». При первом запуске (старые письма) не шлём.
 * Ящиков несколько — в заголовке адрес, нажатие открывает этот ящик
 */
function notifyNewMail(user: string, added: NewMail[]) {
  const first = added[0];
  const body = added.length === 1
    ? `${first.fromName || first.fromAddress || 'Без отправителя'}: ${first.subject || '(без темы)'}`
    : `${added.length} новых писем`;
  const several = accounts.length > 1;
  pushInBackground(() => pushService.sendToCreators({
    title: several ? `Новое письмо · ${user}` : 'Новое письмо',
    body,
    url: several ? `/mail?box=${encodeURIComponent(user)}` : '/mail',
    tag: `mail-${user}`,
  }));
}

/** Папка «Спам», если в ящике нет пометки \Junk (у beget — INBOX.Junk) */
const SPAM_FOLDERS = ['INBOX.Junk', 'INBOX.Spam', 'Junk', 'Spam'];

/**
 * Отдельное короткое соединение для изменений в ящике (перенос в спам). Постоянное соединение
 * открывает «Входящие» только на чтение и ждёт новых писем — его не трогаем.
 */
async function withWritableConnection<T>(account: MailAccount, fn: (imap: ImapFlow) => Promise<T>): Promise<T> {
  const imap = account.newConnection({ disableAutoIdle: true });
  imap.on('error', (err: Error) => logger.warn('Почта: ошибка соединения (изменение ящика)', { user: account.user, err: err.message }));
  try {
    await imap.connect();
  } catch (err) {
    logger.warn('Почта: не удалось подключиться для изменения ящика', { user: account.user, err: err instanceof Error ? err.message : String(err) });
    throw new AppError('Не удалось связаться с почтовым сервером, попробуйте позже', 502);
  }
  try {
    return await fn(imap);
  } finally {
    await imap.logout().catch(() => imap.close());
  }
}

/** Папка «Отправленные», если в ящике нет пометки \Sent */
const SENT_FOLDERS = ['INBOX.Sent', 'Sent', 'INBOX.Sent Messages', 'Sent Messages', 'Отправленные'];

/** Файл, приложенный к письму из CRM */
export interface OutgoingAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface OutgoingMail {
  /** Ящик-отправитель (MAIL_USER / MAIL2_USER) */
  account: string;
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  /** Письмо из CRM, на которое отвечаем: цепочка In-Reply-To / References */
  replyToId?: string;
  attachments: OutgoingAttachment[];
}

/** Копия отправленного письма — в «Отправленные» ящика, чтобы его было видно в почте на телефоне */
async function saveToSent(account: MailAccount, raw: Buffer): Promise<boolean> {
  try {
    return await withWritableConnection(account, async (imap) => {
      const boxes = await imap.list();
      const sent = boxes.find(b => b.specialUse === '\\Sent') ?? boxes.find(b => SENT_FOLDERS.includes(b.path));
      if (!sent) {
        logger.warn('Почта: в ящике нет папки «Отправленные», копия письма не сохранена', { user: account.user });
        return false;
      }
      await imap.append(sent.path, raw, ['\\Seen']);
      return true;
    });
  } catch (err) {
    logger.warn('Почта: не удалось сохранить копию в «Отправленные»', { user: account.user, err: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/** Письма, сохранённые до появления нескольких ящиков, — первого ящика (MAIL_USER) */
async function assignLegacyRows(user: string) {
  const [messages, states] = await Promise.all([
    prisma.mailMessage.updateMany({ where: { account: '' }, data: { account: user } }),
    prisma.mailSyncState.updateMany({ where: { account: '' }, data: { account: user } }),
  ]);
  if (messages.count || states.count) logger.info('Почта: старые письма отнесены к ящику', { user, messages: messages.count });
}

// ─── Чтение из CRM ──────────────────────────────────

const LIST_SELECT = {
  id: true, account: true, fromName: true, fromAddress: true, subject: true, date: true, preview: true, isRead: true,
  _count: { select: { attachments: true } },
} as const;

export const mailService = {
  start() {
    accounts = env.mailAccounts.map(config => new MailAccount(config));
    if (!accounts.length) {
      logger.info('Почта выключена: не заданы MAIL_USER / MAIL_PASSWORD');
      return;
    }
    void assignLegacyRows(accounts[0].user)
      .catch(err => logger.error('Почта: не удалось разметить старые письма', { err }))
      .then(() => { for (const a of accounts) void a.connect(); });
    setInterval(() => {
      for (const a of accounts) {
        if (a.client) void a.requestSync();
        else if (!a.connecting && !a.reconnectTimer) void a.connect();
      }
    }, CHECK_MS);
  },

  /** Ящики с числом непрочитанных — для выбора ящика на странице почты */
  async status() {
    const unread = await prisma.mailMessage.groupBy({ by: ['account', 'isNotification'], where: { isRead: false }, _count: { _all: true } });
    const countOf = (user: string, isNotification: boolean) =>
      unread.find(u => u.account === user && u.isNotification === isNotification)?._count._all ?? 0;
    return {
      configured: accounts.length > 0,
      accounts: accounts.map(a => ({
        user: a.user,
        connected: !!a.client?.usable,
        lastError: a.lastError,
        lastSyncAt: a.lastSyncAt,
        unread: countOf(a.user, false),
        notificationsUnread: countOf(a.user, true),
      })),
    };
  },

  /** «Обновить» в интерфейсе: проверить ящики сейчас */
  async syncNow() {
    if (!accounts.length) throw new AppError('Почта не настроена', 400);
    await Promise.all(accounts.map(a => (a.client ? a.requestSync() : a.connect())));
  },

  async list(params: { account?: string; folder: MailFolder; page: number; pageSize: number; q?: string; unread?: boolean }) {
    const where = {
      isNotification: params.folder === 'notifications',
      ...(params.account && { account: params.account }),
      ...(params.unread && { isRead: false }),
      ...(params.q && {
        OR: [
          { subject: { contains: params.q, mode: 'insensitive' as const } },
          { fromName: { contains: params.q, mode: 'insensitive' as const } },
          { fromAddress: { contains: params.q, mode: 'insensitive' as const } },
          { text: { contains: params.q, mode: 'insensitive' as const } },
        ],
      }),
    };
    const [rows, total] = await Promise.all([
      prisma.mailMessage.findMany({
        where,
        select: LIST_SELECT,
        orderBy: { date: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
      prisma.mailMessage.count({ where }),
    ]);
    return {
      items: rows.map(({ _count, ...r }) => ({ ...r, attachmentsCount: _count.attachments })),
      total,
    };
  },

  /** Непрочитанные во всех подключённых ящиках — бейдж в меню. Уведомления не считаются */
  unreadCount() {
    return prisma.mailMessage.count({ where: { isRead: false, isNotification: false, account: { in: accounts.map(a => a.user) } } });
  },

  /** Письмо целиком; открытое письмо становится прочитанным */
  async get(id: string) {
    const msg = await prisma.mailMessage.findUnique({
      where: { id },
      select: {
        id: true, account: true, fromName: true, fromAddress: true, replyTo: true, to: true, subject: true, date: true,
        text: true, html: true, isRead: true, isNotification: true,
        attachments: { select: { id: true, originalName: true, contentType: true, size: true }, orderBy: { originalName: 'asc' } },
      },
    });
    if (!msg) throw new AppError('Письмо не найдено', 404);
    if (!msg.isRead) await prisma.mailMessage.update({ where: { id }, data: { isRead: true } });
    return {
      ...msg,
      isRead: true,
      attachments: msg.attachments.map(a => ({ ...a, viewable: isViewableType(a.contentType) })),
    };
  },

  async setRead(id: string, isRead: boolean) {
    await prisma.mailMessage.update({ where: { id }, data: { isRead } });
  },

  /** Без ящика — во всех; только в выбранной вкладке */
  async markAllRead(account: string | undefined, folder: MailFolder) {
    await prisma.mailMessage.updateMany({
      where: { isRead: false, isNotification: folder === 'notifications', ...(account && { account }) },
      data: { isRead: true },
    });
  },

  // ─── Правила для входящих ──────────────────────────

  listRules() {
    return prisma.mailRule.findMany({ orderBy: { createdAt: 'asc' } });
  },

  /**
   * Новое или изменённое правило сразу применяется и к уже пришедшим письмам.
   * «Прочитано» не трогает уведомления (там своя отметка), «В уведомления» не меняет прочитанность
   */
  async saveRule(id: string | null, input: MailRuleInput) {
    if (!input.fromContains && !input.subjectContains && !input.textContains) {
      throw new AppError('Укажите отправителя, тему или текст письма', 400);
    }
    return prisma.$transaction(async (tx) => {
      if (id && !(await tx.mailRule.findUnique({ where: { id }, select: { id: true } }))) {
        throw new AppError('Правило не найдено', 404);
      }
      const rule = id
        ? await tx.mailRule.update({ where: { id }, data: input })
        : await tx.mailRule.create({ data: input });
      // Сверяем той же matchMailRule, что и новые письма: в базе «ё» и «е» различаются, а здесь нет
      const candidates = await tx.mailMessage.findMany({
        where: {
          ...(rule.account ? { account: rule.account } : {}),
          isNotification: false,
          ...(rule.action === 'READ' ? { isRead: false } : {}),
        },
        select: { id: true, account: true, fromName: true, fromAddress: true, subject: true, text: true },
      });
      const ids = candidates.filter(m => matchMailRule(rule, m)).map(m => m.id);
      const applied = await tx.mailMessage.updateMany({
        where: { id: { in: ids } },
        data: rule.action === 'READ' ? { isRead: true } : { isNotification: true },
      });
      return { rule, applied: applied.count };
    });
  },

  /** Письма, уже попавшие под правило, остаются где были */
  async deleteRule(id: string) {
    const { count } = await prisma.mailRule.deleteMany({ where: { id } });
    if (!count) throw new AppError('Правило не найдено', 404);
  },

  /** «Во входящие» / «В уведомления» для одного письма */
  async setNotification(id: string, isNotification: boolean) {
    await prisma.mailMessage.update({ where: { id }, data: { isNotification } });
  },

  /** Только из CRM: в ящике письмо остаётся, повторно не скачивается (UID уже пройден) */
  async delete(id: string) {
    const attachments = await prisma.mailAttachment.findMany({ where: { messageId: id }, select: { filename: true } });
    await prisma.mailMessage.delete({ where: { id } });
    await Promise.all(attachments.map(a => fs.promises.unlink(path.join(MAIL_ATTACHMENTS_DIR, a.filename)).catch(() => undefined)));
  },

  /**
   * «В спам»: письмо переносится в папку «Спам» в его ящике и удаляется из CRM.
   * Если в ящике его уже нет (удалили с телефона) — просто убираем из CRM.
   */
  async moveToSpam(id: string) {
    const msg = await prisma.mailMessage.findUnique({ where: { id }, select: { account: true, mailbox: true, uidValidity: true, uid: true } });
    if (!msg) throw new AppError('Письмо не найдено', 404);
    const account = findAccount(msg.account);

    await withWritableConnection(account, async (imap) => {
      const boxes = await imap.list();
      const spam = boxes.find(b => b.specialUse === '\\Junk') ?? boxes.find(b => SPAM_FOLDERS.includes(b.path));
      if (!spam) throw new AppError('В почтовом ящике нет папки «Спам»', 400);
      const lock = await imap.getMailboxLock(msg.mailbox);
      try {
        // Папку пересоздали — UID писем в ней другие, переносить по старому UID нельзя
        if (imap.mailbox && BigInt(imap.mailbox.uidValidity) !== msg.uidValidity) {
          throw new AppError('Папка в ящике изменилась, обновите почту и попробуйте снова', 409);
        }
        await imap.messageMove(String(msg.uid), spam.path, { uid: true });
      } finally {
        lock.release();
      }
    });
    await mailService.delete(id);
  },

  /**
   * Отправка письма из CRM по SMTP от имени ящика. Копия кладётся в «Отправленные» ящика в фоне:
   * с большими вложениями вместе с отправкой это дольше 60 с nginx, и ушедшее письмо выглядело неотправленным
   */
  async send(input: OutgoingMail) {
    const account = findAccount(input.account);
    const { config } = account;

    let inReplyTo: string | undefined;
    let references: string | undefined;
    if (input.replyToId) {
      const original = await prisma.mailMessage.findUnique({ where: { id: input.replyToId }, select: { messageId: true } });
      if (!original) throw new AppError('Письмо, на которое вы отвечаете, не найдено', 404);
      inReplyTo = original.messageId ?? undefined;
      references = replyReferences(original.messageId);
    }

    const raw = await new MailComposer({
      from: config.fromName ? { name: config.fromName, address: config.user } : config.user,
      to: input.to,
      cc: input.cc.length ? input.cc : undefined,
      subject: input.subject,
      text: input.text,
      html: textToHtml(input.text),
      inReplyTo,
      references,
      attachments: input.attachments.map(a => ({ filename: a.filename, content: a.content, contentType: a.contentType })),
    }).compile().build();

    const transport = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpPort === 465,
      auth: { user: config.user, pass: config.password },
      connectionTimeout: 20 * 1000,
      greetingTimeout: 20 * 1000,
      socketTimeout: 60 * 1000,
    });
    try {
      await transport.sendMail({ envelope: { from: config.user, to: [...input.to, ...input.cc] }, raw });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn('Почта: не удалось отправить письмо', { user: config.user, host: config.smtpHost, err: message });
      throw new AppError(`Не удалось отправить письмо: ${message.slice(0, 200)}`, 502);
    } finally {
      transport.close();
    }
    logger.info('Почта: письмо отправлено', { user: config.user, recipients: input.to.length + input.cc.length });

    void saveToSent(account, raw).then(saved => {
      if (saved) return;
      pushInBackground(() => pushService.sendToCreators({
        title: 'Копия письма не сохранилась',
        body: `Письмо «${input.subject || '(без темы)'}» отправлено, но в «Отправленных» его нет`.slice(0, 200),
        url: '/mail',
        tag: 'mail-sent-copy',
      }));
    });
  },

  async attachment(id: string) {
    const att = await prisma.mailAttachment.findUnique({ where: { id } });
    if (!att) throw new AppError('Вложение не найдено', 404);
    return {
      path: path.join(MAIL_ATTACHMENTS_DIR, att.filename),
      originalName: att.originalName,
      contentType: safeContentType(att.contentType),
    };
  },
};

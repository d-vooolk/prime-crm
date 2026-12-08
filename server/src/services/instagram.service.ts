import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import { prisma } from '../prisma/client';
import { isLiteMode } from '../utils/liteMode';
import { logger } from '../utils/logger';
import { ROLES } from '../utils/roles';
import { IgAttachment, IgEvent, graphErrorMessage, replyWindow, sendMessageBody } from './instagram.logic';
import { pushInBackground, pushService } from './push.service';

/**
 * Переписка в Instagram Direct: вебхук Meta складывает сообщения в InstagramMessage, раздел «Директ»
 * показывает диалоги и отвечает от имени аккаунта (Graph API, маркер системного пользователя).
 */
const GRAPH = 'https://graph.facebook.com/v21.0';
/** Профиль собеседника (имя, @username, аватар) перечитывается не чаще раза в сутки */
const PROFILE_TTL_MS = 24 * 60 * 60 * 1000;
/** Сообщений в открытом диалоге — последние */
const DIALOG_MESSAGES = 300;

interface AuthorUser { name: string }

export interface IgDialog {
  igUserId: string;
  username: string | null;
  name: string | null;
  profilePic: string | null;
  lastText: string | null;
  lastFromUs: boolean;
  lastHasAttachments: boolean;
  lastAt: Date;
  lastIncomingAt: Date | null;
  unread: number;
}

async function graph<T>(path: string, init?: { method: 'POST'; body: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${GRAPH}/${path}`, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${env.instagramAccessToken}`,
        ...(init ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    logger.error('instagram: Meta не ответила', { err, path: path.split('?')[0] });
    throw new AppError('Instagram не ответил, попробуйте ещё раз', 502);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = graphErrorMessage(body);
    logger.warn('instagram: Graph API вернул ошибку', { status: res.status, path: path.split('?')[0], message });
    throw new AppError(`Instagram: ${message ?? `ошибка ${res.status}`}`, 502);
  }
  return body as T;
}

/** Имя и @username собеседника из профиля — подписи диалогов в «Директе» */
async function refreshContact(igUserId: string, force = false) {
  if (!env.instagramAccessToken) return;
  const contact = await prisma.instagramContact.findUnique({ where: { igUserId } });
  if (!force && contact?.fetchedAt && Date.now() - contact.fetchedAt.getTime() < PROFILE_TTL_MS) return;
  const profile = await graph<{ name?: string; username?: string; profile_pic?: string }>(
    `${encodeURIComponent(igUserId)}?fields=name,username,profile_pic`,
  );
  const data = {
    name: profile.name || null,
    username: profile.username || null,
    profilePic: profile.profile_pic || null,
    fetchedAt: new Date(),
  };
  await prisma.instagramContact.upsert({ where: { igUserId }, create: { igUserId, ...data }, update: data });
}

function refreshContactInBackground(igUserId: string) {
  refreshContact(igUserId).catch(err => logger.warn('instagram: профиль собеседника не прочитан', { err, igUserId }));
}

/** Диалог прочитан до момента at (ответ — тоже прочтение: раньше него клиент уже не ждёт) */
async function markReadUntil(igUserId: string, at: Date) {
  const contact = await prisma.instagramContact.findUnique({ where: { igUserId }, select: { readAt: true } });
  if (contact?.readAt && contact.readAt >= at) return;
  await prisma.instagramContact.upsert({ where: { igUserId }, create: { igUserId, readAt: at }, update: { readAt: at } });
}

async function lastIncomingAt(igUserId: string): Promise<Date | null> {
  const last = await prisma.instagramMessage.findFirst({
    where: { igUserId, fromUs: false },
    orderBy: { sentAt: 'desc' },
    select: { sentAt: true },
  });
  return last?.sentAt ?? null;
}

function pushIncoming(igUserId: string, text: string | null, attachments: IgAttachment[]) {
  pushInBackground(async () => {
    const contact = await prisma.instagramContact.findUnique({ where: { igUserId } });
    const who = contact?.name || (contact?.username ? `@${contact.username}` : 'Instagram');
    await pushService.sendToRole(ROLES.MANAGER, {
      title: `Директ: ${who}`,
      body: text?.slice(0, 160) || (attachments.length ? 'Вложение' : 'Новое сообщение'),
      url: `/direct?u=${encodeURIComponent(igUserId)}`,
      // Несколько сообщений подряд заменяют одно уведомление, а не копятся
      tag: `instagram-${igUserId}`,
    });
  });
}

export const instagramService = {
  async saveEvents(events: IgEvent[]) {
    // После тревожной кнопки клиентские данные не копим: Meta получает 200, сообщение не сохраняется
    if (!events.length || await isLiteMode()) return;
    for (const e of events) {
      if (e.kind === 'deleted') {
        await prisma.instagramMessage.deleteMany({ where: { mid: e.mid } });
        continue;
      }
      // Meta повторяет доставку, если ответ задержался, — тот же mid не записываем второй раз.
      // Свой ответ из CRM уже сохранён при отправке — его эхо тоже пропускается
      const exists = await prisma.instagramMessage.findUnique({ where: { mid: e.mid }, select: { id: true } });
      if (exists) continue;
      try {
        await prisma.instagramMessage.create({
          data: {
            mid: e.mid,
            igUserId: e.igUserId,
            fromUs: e.fromUs,
            text: e.text,
            attachments: e.attachments.length ? (e.attachments as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
            sentAt: e.sentAt,
          },
        });
      } catch (err) {
        // Эхо пришло одновременно с ответом на отправку — запись уже есть
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
        throw err;
      }
      if (e.fromUs) {
        // Ответили из приложения Instagram — диалог прочитан
        await markReadUntil(e.igUserId, e.sentAt);
      } else {
        await refreshContact(e.igUserId).catch(err => logger.warn('instagram: профиль собеседника не прочитан', { err }));
        pushIncoming(e.igUserId, e.text, e.attachments);
      }
    }
    logger.info('instagram: сообщения сохранены', { count: events.length });
  },

  /** Диалоги — по последнему сообщению, новые сверху */
  async dialogs(): Promise<IgDialog[]> {
    const rows = await prisma.$queryRaw<IgDialog[]>`
      SELECT m."igUserId", m."text" AS "lastText", m."fromUs" AS "lastFromUs",
        (m."attachments" IS NOT NULL) AS "lastHasAttachments", m."sentAt" AS "lastAt",
        c."username", c."name", c."profilePic",
        (SELECT max(i."sentAt") FROM "InstagramMessage" i
          WHERE i."igUserId" = m."igUserId" AND NOT i."fromUs") AS "lastIncomingAt",
        (SELECT count(*)::int FROM "InstagramMessage" u
          WHERE u."igUserId" = m."igUserId" AND NOT u."fromUs"
            AND (c."readAt" IS NULL OR u."sentAt" > c."readAt")) AS "unread"
      FROM (
        SELECT DISTINCT ON ("igUserId") * FROM "InstagramMessage" ORDER BY "igUserId", "sentAt" DESC
      ) m
      LEFT JOIN "InstagramContact" c ON c."igUserId" = m."igUserId"
      ORDER BY m."sentAt" DESC
      LIMIT 300`;
    // Собеседник без профиля (написал до появления раздела) — подписи подтянутся к следующему обновлению
    rows.filter(r => !r.username && !r.name).slice(0, 10).forEach(r => refreshContactInBackground(r.igUserId));
    return rows;
  },

  /** Диалогов с непрочитанными — бейдж в меню */
  async unreadCount(): Promise<number> {
    const [row] = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(DISTINCT m."igUserId")::int AS n
      FROM "InstagramMessage" m
      LEFT JOIN "InstagramContact" c ON c."igUserId" = m."igUserId"
      WHERE NOT m."fromUs" AND (c."readAt" IS NULL OR m."sentAt" > c."readAt")`;
    return row?.n ?? 0;
  },

  async dialog(igUserId: string) {
    const [contact, latest, incomingAt] = await Promise.all([
      prisma.instagramContact.findUnique({ where: { igUserId } }),
      prisma.instagramMessage.findMany({
        where: { igUserId },
        orderBy: { sentAt: 'desc' },
        take: DIALOG_MESSAGES,
        select: { id: true, mid: true, fromUs: true, text: true, attachments: true, sentAt: true, sentByName: true },
      }),
      lastIncomingAt(igUserId),
    ]);
    if (!latest.length) throw new AppError('Диалог не найден', 404);
    return {
      igUserId,
      username: contact?.username ?? null,
      name: contact?.name ?? null,
      profilePic: contact?.profilePic ?? null,
      lastIncomingAt: incomingAt,
      window: replyWindow(incomingAt),
      canSend: !!(env.instagramAccessToken && env.instagramAccountId),
      messages: latest.reverse(),
    };
  },

  async markRead(igUserId: string) {
    await markReadUntil(igUserId, new Date());
  },

  async send(igUserId: string, text: string, user: AuthorUser) {
    if (!env.instagramAccessToken || !env.instagramAccountId) {
      throw new AppError('Отправка в Instagram не настроена (INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_ACCOUNT_ID)', 503);
    }
    const incomingAt = await lastIncomingAt(igUserId);
    if (!incomingAt) throw new AppError('Диалог не найден', 404);
    const window = replyWindow(incomingAt);
    if (window === 'closed') {
      throw new AppError('Клиент писал больше 7 дней назад — Instagram не даёт ответить, пока он не напишет снова', 400);
    }
    const res = await graph<{ message_id?: string }>(`${encodeURIComponent(env.instagramAccountId)}/messages`, {
      method: 'POST',
      body: sendMessageBody(igUserId, text, window),
    });
    const sentAt = new Date();
    // Без id сообщение всё равно ушло — сохраняем под своим, эхо от Meta добавит его ещё раз под настоящим
    const mid = res.message_id || `crm-${igUserId}-${sentAt.getTime()}`;
    const message = await prisma.instagramMessage.upsert({
      where: { mid },
      create: { mid, igUserId, fromUs: true, text, sentAt, sentByName: user.name },
      update: { sentByName: user.name },
      select: { id: true, mid: true, fromUs: true, text: true, attachments: true, sentAt: true, sentByName: true },
    });
    await markReadUntil(igUserId, sentAt);
    logger.info('instagram: ответ отправлен', { igUserId, humanAgent: window === 'humanAgent' });
    return message;
  },
};

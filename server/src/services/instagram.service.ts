import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import { prisma } from '../prisma/client';
import { isLiteMode } from '../utils/liteMode';
import { logger } from '../utils/logger';
import { ROLES } from '../utils/roles';
import { IG_ECHO_MATCH_MS, IgAttachment, IgEvent, fetchErrorCause, graphErrorMessage, isRetryableFetchError, matchSentEcho, replyWindow, sendMessageBody } from './instagram.logic';
import { draftDelayedView } from './draftDelayed.logic';
import { asDraftBookings, splitAiParts } from './instagramAi.logic';
import { pushInBackground, pushService } from './push.service';
import { liveEvents } from '../utils/liveEvents';

/**
 * Переписка в Instagram Direct: вебхук Meta складывает сообщения в InstagramMessage, раздел «Директ»
 * показывает диалоги и отвечает от имени аккаунта (Graph API, маркер системного пользователя).
 */
const GRAPH = 'https://graph.facebook.com/v21.0';
/** Профиль собеседника (имя, @username, аватар) перечитывается не чаще раза в сутки */
const PROFILE_TTL_MS = 24 * 60 * 60 * 1000;
/** Тема пушей «Директа»: кто выключил её у себя (PushMute), уведомлений о сообщениях не получает */
export const INSTAGRAM_PUSH_TOPIC = 'instagram';
/** Сообщений в открытом диалоге — последние */
const DIALOG_MESSAGES = 300;

interface AuthorUser { name: string }

/**
 * Сигналы для нейросети (services/instagramAi.service.ts подписывается при загрузке): клиент написал —
 * через паузу бот готовит ответ; ответили мы — черновик больше не нужен. Без прямого импорта: иначе
 * сервисы импортировали бы друг друга
 */
export const instagramHooks: {
  onIncoming: (igUserId: string) => void;
  onOutgoing: (igUserId: string) => void;
} = { onIncoming: () => {}, onOutgoing: () => {} };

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
  /** Бот передал диалог человеку, и ему ещё не ответили: причина */
  waitingReason: string | null;
}

/** Пауза перед повтором запроса, оборвавшегося на уровне сети */
const GRAPH_RETRY_MS = 500;

async function graph<T>(path: string, init?: { method: 'POST'; body: unknown }): Promise<T> {
  const request = () => fetch(`${GRAPH}/${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${env.instagramAccessToken}`,
      ...(init ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  let res: Response;
  try {
    try {
      res = await request();
    } catch (err) {
      // Соединение из пула уже закрыто Meta — один повтор по новому соединению
      if (!isRetryableFetchError(err)) throw err;
      logger.warn('instagram: соединение с Meta оборвалось, повтор', { cause: fetchErrorCause(err), path: path.split('?')[0] });
      await new Promise(resolve => setTimeout(resolve, GRAPH_RETRY_MS));
      res = await request();
    }
  } catch (err) {
    logger.error('instagram: Meta не ответила', { err, cause: fetchErrorCause(err), path: path.split('?')[0] });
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

const MESSAGE_SELECT = {
  id: true, mid: true, fromUs: true, text: true, attachments: true, sentAt: true, sentByName: true, byAi: true,
} as const;

/** Пришло эхо — ищем ответ из CRM, который его ждёт. Нашёлся — mid эха переходит к нему */
async function claimEcho(igUserId: string, mid: string, text: string | null, sentAt: Date): Promise<boolean> {
  const waiting = await prisma.instagramMessage.findMany({
    where: {
      igUserId,
      fromUs: true,
      awaitingEcho: true,
      sentAt: { gte: new Date(sentAt.getTime() - IG_ECHO_MATCH_MS), lte: new Date(sentAt.getTime() + IG_ECHO_MATCH_MS) },
    },
    select: { id: true, text: true, sentAt: true },
  });
  const sent = matchSentEcho(waiting, { text, sentAt });
  if (!sent) return false;
  await prisma.instagramMessage.update({ where: { id: sent.id }, data: { mid, awaitingEcho: false } });
  return true;
}

/**
 * Эхо обогнало ответ Meta на отправку и уже записано без автора — подписываем его.
 * Нет такого — ответ сохраняется сам и ждёт эхо (awaitingEcho)
 */
async function saveSent(
  igUserId: string, sendId: string | undefined, text: string, sentAt: Date, author: string, byAi: boolean,
) {
  const echoes = await prisma.instagramMessage.findMany({
    where: {
      igUserId,
      fromUs: true,
      sentByName: null,
      awaitingEcho: false,
      sentAt: { gte: new Date(sentAt.getTime() - IG_ECHO_MATCH_MS) },
    },
    select: { id: true, text: true, sentAt: true },
  });
  const echo = matchSentEcho(echoes, { text, sentAt });
  if (echo) {
    return prisma.instagramMessage.update({ where: { id: echo.id }, data: { sentByName: author, byAi }, select: MESSAGE_SELECT });
  }
  // Без id отправки сообщение всё равно ушло — сохраняем под своим, эхо его заменит
  const mid = sendId || `crm-${igUserId}-${sentAt.getTime()}`;
  return prisma.instagramMessage.upsert({
    where: { mid },
    create: { mid, igUserId, fromUs: true, text, sentAt, sentByName: author, awaitingEcho: true, byAi },
    update: { sentByName: author, byAi },
    select: MESSAGE_SELECT,
  });
}

function pushIncoming(igUserId: string, text: string | null, attachments: IgAttachment[]) {
  pushInBackground(async () => {
    const contact = await prisma.instagramContact.findUnique({ where: { igUserId } });
    const who = contact?.name || (contact?.username ? `@${contact.username}` : 'Instagram');
    await pushService.sendToRoleTopic(ROLES.MANAGER, INSTAGRAM_PUSH_TOPIC, {
      title: `Директ: ${who}`,
      body: text?.slice(0, 160) || (attachments.length ? 'Вложение' : 'Новое сообщение'),
      url: `/direct?u=${encodeURIComponent(igUserId)}`,
      // Несколько сообщений подряд заменяют одно уведомление, а не копятся
      tag: `instagram-${igUserId}`,
    });
  });
}

/**
 * Клиент прочитал: до времени прочитанного сообщения (по mid), иначе — до времени события.
 * Время только растёт — поздно пришедшее старое событие «Просмотрено» не откатывает
 */
async function markSeenByClient(igUserId: string, mid: string | null, at: Date) {
  const seen = mid ? await prisma.instagramMessage.findUnique({ where: { mid }, select: { sentAt: true } }) : null;
  const seenAt = seen?.sentAt ?? at;
  const contact = await prisma.instagramContact.findUnique({ where: { igUserId }, select: { clientSeenAt: true } });
  if (contact?.clientSeenAt && contact.clientSeenAt >= seenAt) return;
  await prisma.instagramContact.upsert({
    where: { igUserId },
    create: { igUserId, clientSeenAt: seenAt },
    update: { clientSeenAt: seenAt },
  });
  liveEvents.publish({ type: 'instagram', igUserId });
}

/**
 * Бот передал диалог человеку, и человек ещё не ответил. Ответ бота «Сейчас уточню» — не ответ,
 * поэтому сверяем по сообщениям, а не снимаем отметку при любой отправке. c — InstagramContact
 */
const WAITING_HUMAN = Prisma.sql`(c."waitingHumanSince" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "InstagramMessage" h
  WHERE h."igUserId" = c."igUserId" AND h."fromUs" AND NOT h."byAi" AND h."sentAt" > c."waitingHumanSince"))`;

export const instagramService = {
  async saveEvents(events: IgEvent[]) {
    // После тревожной кнопки клиентские данные не копим: Meta получает 200, сообщение не сохраняется
    if (!events.length || await isLiteMode()) return;
    for (const e of events) {
      if (e.kind === 'seen') {
        await markSeenByClient(e.igUserId, e.mid, e.at);
        continue;
      }
      if (e.kind === 'deleted') {
        const gone = await prisma.instagramMessage.findUnique({ where: { mid: e.mid }, select: { igUserId: true } });
        await prisma.instagramMessage.deleteMany({ where: { mid: e.mid } });
        if (gone) liveEvents.publish({ type: 'instagram', igUserId: gone.igUserId });
        continue;
      }
      // Meta повторяет доставку, если ответ задержался, — тот же mid не записываем второй раз
      const exists = await prisma.instagramMessage.findUnique({ where: { mid: e.mid }, select: { id: true } });
      if (exists) continue;
      // Эхо ответа из CRM: он уже сохранён при отправке под id отправки — забирает mid эха
      if (e.fromUs && await claimEcho(e.igUserId, e.mid, e.text, e.sentAt)) {
        liveEvents.publish({ type: 'instagram', igUserId: e.igUserId });
        continue;
      }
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
      // Открытые страницы CRM — сразу, до профиля собеседника и пуша
      liveEvents.publish({ type: 'instagram', igUserId: e.igUserId });
      if (e.fromUs) {
        // Ответили из приложения Instagram — диалог прочитан
        await markReadUntil(e.igUserId, e.sentAt);
        instagramHooks.onOutgoing(e.igUserId);
      } else {
        await refreshContact(e.igUserId).catch(err => logger.warn('instagram: профиль собеседника не прочитан', { err }));
        pushIncoming(e.igUserId, e.text, e.attachments);
        instagramHooks.onIncoming(e.igUserId);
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
            AND (c."readAt" IS NULL OR u."sentAt" > c."readAt")) AS "unread",
        CASE WHEN ${WAITING_HUMAN} THEN coalesce(c."aiPauseReason", '') END AS "waitingReason"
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

  /** Диалогов, где клиент ждёт: непрочитанные и переданные ботом человеку — бейдж в меню */
  async unreadCount(): Promise<number> {
    const [row] = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(DISTINCT m."igUserId")::int AS n
      FROM "InstagramMessage" m
      LEFT JOIN "InstagramContact" c ON c."igUserId" = m."igUserId"
      WHERE NOT m."fromUs" AND (c."readAt" IS NULL OR m."sentAt" > c."readAt" OR ${WAITING_HUMAN})`;
    return row?.n ?? 0;
  },

  async dialog(igUserId: string) {
    const [contact, latest, incomingAt, [waiting]] = await Promise.all([
      prisma.instagramContact.findUnique({ where: { igUserId } }),
      prisma.instagramMessage.findMany({
        where: { igUserId },
        orderBy: { sentAt: 'desc' },
        take: DIALOG_MESSAGES,
        select: MESSAGE_SELECT,
      }),
      lastIncomingAt(igUserId),
      prisma.$queryRaw<{ waiting: boolean }[]>`
        SELECT ${WAITING_HUMAN} AS "waiting" FROM "InstagramContact" c WHERE c."igUserId" = ${igUserId}`,
    ]);
    if (!latest.length) throw new AppError('Диалог не найден', 404);
    return {
      igUserId,
      username: contact?.username ?? null,
      name: contact?.name ?? null,
      profilePic: contact?.profilePic ?? null,
      lastIncomingAt: incomingAt,
      // Клиент прочитал наши сообщения до этого времени — «Просмотрено»
      clientSeenAt: contact?.clientSeenAt ?? null,
      window: replyWindow(incomingAt),
      canSend: !!(env.instagramAccessToken && env.instagramAccountId),
      // Нейросеть в этом диалоге: черновик ответа и пауза (services/instagramAi.service.ts)
      ai: {
        // Части — отдельные сообщения клиенту, delayMs — пауза перед частью (в старых черновиках часть одна)
        draftParts: contact?.aiDraft ? splitAiParts(contact.aiDraft) : [],
        draftBookings: asDraftBookings(contact?.aiDraftBooking),
        draftNote: contact?.aiDraftNote ?? null,
        draftAt: contact?.aiDraftAt ?? null,
        // Отправленный черновик: часть, которая ждёт паузу
        delayed: draftDelayedView(contact?.draftDelayed),
        paused: contact?.aiPaused ?? false,
        pauseReason: contact?.aiPauseReason ?? null,
        waitingHuman: waiting?.waiting ?? false,
      },
      messages: latest.reverse(),
    };
  },

  /** Уведомления из Instagram у своего аккаунта: muted — не присылать пуши и не показывать счётчик */
  async notifications(userId: string) {
    const mute = await prisma.pushMute.findUnique({ where: { userId_topic: { userId, topic: INSTAGRAM_PUSH_TOPIC } } });
    return { muted: !!mute };
  },

  async setNotifications(userId: string, muted: boolean) {
    if (muted) {
      await prisma.pushMute.upsert({
        where: { userId_topic: { userId, topic: INSTAGRAM_PUSH_TOPIC } },
        create: { userId, topic: INSTAGRAM_PUSH_TOPIC },
        update: {},
      });
    } else {
      await prisma.pushMute.deleteMany({ where: { userId, topic: INSTAGRAM_PUSH_TOPIC } });
    }
    return { muted };
  },

  /** Диалог больше не ждёт человека: «Разобрано» или бота включили снова */
  async clearWaiting(igUserId: string) {
    await prisma.instagramContact.updateMany({ where: { igUserId }, data: { waitingHumanSince: null } });
    liveEvents.publish({ type: 'instagram', igUserId });
  },

  async markRead(igUserId: string) {
    await markReadUntil(igUserId, new Date());
    // Счётчики непрочитанных у других менеджеров
    liveEvents.publish({ type: 'instagram', igUserId });
  },

  /** byAi — ответ нейросети в режиме «Автоответ» (автор — «Нейросеть») */
  async send(igUserId: string, text: string, user: AuthorUser, byAi = false) {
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
    const message = await saveSent(igUserId, res.message_id, text, sentAt, user.name, byAi);
    instagramHooks.onOutgoing(igUserId);
    await markReadUntil(igUserId, sentAt);
    liveEvents.publish({ type: 'instagram', igUserId });
    logger.info('instagram: ответ отправлен', { igUserId, humanAgent: window === 'humanAgent' });
    return message;
  },
};

import { randomUUID } from 'crypto';
import webpush from 'web-push';
import { prisma } from '../prisma/client';
import { logger } from '../utils/logger';
import { recentPushes } from '../utils/recentPushes';
import { ROLE_LEVEL, ROLES } from '../utils/roles';
import { dealPayments, dealServicemen } from './accounting/salaryCalc';
import { adjustmentPushPayload } from './accounting/adjustmentPush';

/**
 * Пуш-уведомления на телефоны и компьютеры сотрудников (PWA).
 * Ключи VAPID — в .env (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT). Без них пуши
 * просто выключены: всё остальное работает, а настройка в интерфейсе скажет, что они недоступны.
 */
export interface PushPayload {
  title: string;
  body: string;
  /** Куда перейти по нажатию на уведомление */
  url?: string;
  /** Уведомления с одинаковым tag заменяют друг друга, а не копятся */
  tag?: string;
  /** Сколько секунд пуш ещё имеет смысл доставлять (звонок — минуту); по умолчанию 12 часов */
  ttl?: number;
}

let configured: boolean | null = null;

function ensureConfigured(): boolean {
  if (configured !== null) return configured;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  configured = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
  if (configured) {
    webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:admin@prime-auto.by', VAPID_PUBLIC_KEY!, VAPID_PRIVATE_KEY!);
  } else {
    logger.warn('Пуш-уведомления выключены: не заданы VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY');
  }
  return configured;
}

export const pushService = {
  publicKey(): string | null {
    return ensureConfigured() ? process.env.VAPID_PUBLIC_KEY! : null;
  },

  async subscribe(user: { id: string; name: string }, sub: { endpoint: string; p256dh: string; auth: string }, userAgent?: string) {
    // Одно устройство — одна подписка: при входе другим пользователем подписка переходит к нему
    await prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      update: { p256dh: sub.p256dh, auth: sub.auth, userId: user.id, userName: user.name, userAgent: userAgent ?? null },
      create: { ...sub, userId: user.id, userName: user.name, userAgent: userAgent ?? null },
    });
  },

  async unsubscribe(endpoint: string) {
    await prisma.pushSubscription.deleteMany({ where: { endpoint } });
  },

  /** Отправка на все устройства пользователей. Ошибки не пробрасываются — пуш не должен ломать основное действие */
  async sendToUsers(userIds: string[], { ttl, ...payload }: PushPayload) {
    if (!userIds.length || !ensureConfigured()) return;
    const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: [...new Set(userIds)] } } });
    if (!subs.length) return;
    // id — общий у уведомления на телефоне и записи в recentPushes: приложение переходит по нему один раз
    const id = randomUUID();
    const url = payload.url || '/schedule';
    recentPushes.remember(subs.map(s => s.userId), { id, url, title: payload.title, body: payload.body, at: Date.now() });
    const body = JSON.stringify({ ...payload, url, id });
    await Promise.all(subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: ttl ?? 60 * 60 * 12 });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // Подписка больше не существует (удалили приложение, отозвали разрешение)
        if (status === 404 || status === 410) {
          await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        } else {
          logger.warn('Не удалось отправить пуш', { status, user: s.userName });
        }
      }
    }));
  },

  /** id пользователей с ролью minRole и выше (уволенные — нет) плюс мастер-доступ */
  async roleUserIds(minRole: typeof ROLES[keyof typeof ROLES]): Promise<string[]> {
    const roles = Object.entries(ROLE_LEVEL).filter(([, lvl]) => lvl <= ROLE_LEVEL[minRole]).map(([r]) => r);
    const users = await prisma.serviceman.findMany({ where: { isDismissed: false, role: { in: roles } }, select: { id: true } });
    return [...users.map(u => u.id), 'master'];
  },

  /** Только сотрудникам с ролью «Создатель» (без мастер-доступа и младших ролей) */
  async sendToCreators(payload: PushPayload) {
    if (!ensureConfigured()) return;
    const users = await prisma.serviceman.findMany({ where: { isDismissed: false, role: ROLES.CREATOR }, select: { id: true } });
    await pushService.sendToUsers(users.map(u => u.id), payload);
  },

  /** Как sendToRole, но без тех, кто выключил эту тему у себя (PushMute; instagram — «Директ») */
  async sendToRoleTopic(minRole: typeof ROLES[keyof typeof ROLES], topic: string, payload: PushPayload) {
    if (!ensureConfigured()) return;
    const [ids, muted] = await Promise.all([
      pushService.roleUserIds(minRole),
      prisma.pushMute.findMany({ where: { topic }, select: { userId: true } }),
    ]);
    const off = new Set(muted.map(m => m.userId));
    await pushService.sendToUsers(ids.filter(id => !off.has(id)), payload);
  },

  /** Всем пользователям с ролью minRole и выше (и мастер-доступу) */
  async sendToRole(minRole: typeof ROLES[keyof typeof ROLES], payload: PushPayload) {
    if (!ensureConfigured()) return;
    await pushService.sendToUsers(await pushService.roleUserIds(minRole), payload);
  },

  /**
   * Новая запись: менеджерам, директорам и создателю — всегда, а мастеру записи — даже если он
   * сотрудник. Каждому по одному уведомлению (sendToUsers убирает повторы), кроме автора записи.
   */
  async sendNewRecord(servicemanName: string | null | undefined, authorId: string | undefined, payload: PushPayload) {
    if (!ensureConfigured()) return;
    const ids = await pushService.roleUserIds(ROLES.MANAGER);
    if (servicemanName) {
      const s = await prisma.serviceman.findUnique({ where: { name: servicemanName }, select: { id: true, isDismissed: true } });
      if (s && !s.isDismissed) ids.push(s.id);
    }
    // Тому, кто создал запись, уведомление о ней не нужно
    await pushService.sendToUsers(ids.filter(id => id !== authorId), payload);
  },

  /**
   * Сделка закрыта: каждому сотруднику, делавшему работы, — его заработок с неё
   * (процент с его позиций, как в зарплате). Кроме того, кто закрыл, и тех, кому вышло 0.
   */
  async sendDealPayments(
    items: Parameters<typeof dealPayments>[0],
    authorId: string | undefined,
    payload: (amount: number) => PushPayload,
  ) {
    if (!ensureConfigured()) return;
    const names = dealServicemen(items);
    if (!names.length) return;
    const staff = await prisma.serviceman.findMany({
      where: { name: { in: names }, isDismissed: false },
      select: { id: true, name: true, profitPercent: true },
    });
    const payments = dealPayments(items, new Map(staff.map(s => [s.name, s.profitPercent])));
    await Promise.all(staff.map(async (s) => {
      const amount = payments.get(s.name) ?? 0;
      if (amount <= 0 || s.id === authorId) return;
      await pushService.sendToUsers([s.id], payload(amount));
    }));
  },

  /** Штраф или премия — тому, кому назначены (кроме того, кто назначил сам себе, и уволенных) */
  async sendSalaryAdjustment(
    adj: Parameters<typeof adjustmentPushPayload>[0] & { servicemanName: string },
    authorId: string | undefined,
  ) {
    if (!ensureConfigured()) return;
    const s = await prisma.serviceman.findUnique({ where: { name: adj.servicemanName }, select: { id: true, isDismissed: true } });
    if (!s || s.isDismissed || s.id === authorId) return;
    await pushService.sendToUsers([s.id], adjustmentPushPayload(adj));
  },
};

/** Пуш в фоне: вызывающий код не ждёт и не падает */
export function pushInBackground(task: () => Promise<unknown>) {
  task().catch(err => logger.error('Ошибка отправки пуша', { err }));
}

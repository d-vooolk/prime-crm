import { SmsType } from '@prisma/client';
import { prisma } from '../prisma/client';
import { smsBy, SmsByNoResponseError } from './smsby.provider';
import { balanceStep, lowBalanceText } from './smsBalance.logic';
import { logger } from '../utils/logger';
import { publicRecordService } from './publicRecord.service';
import { smsFailureNotice } from './smsFailure.logic';
import { pushInBackground, pushService } from './push.service';
import { createThrottle } from '../utils/pushThrottle';
import { ROLES } from '../utils/roles';
import { isReminderDue, REMINDER_FROM_MS, REMINDER_UNTIL_MS } from './smsReminder.logic';

const pad = (n: number) => String(n).padStart(2, '0');

const formatDate = (d: Date) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
const formatTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

interface TemplateVars {
  clientName: string;
  date: string;
  time: string;
  carBrand: string;
  carModel: string;
  plateNumber: string;
  companyName: string;
  services: string;
  /** Ссылка на страницу записи для клиента */
  link: string;
}

// Закрывающую скобку вне квантификатора экранировать не нужно — \} избыточно.
const PLACEHOLDER = /\{\{(\w+)}}/g;

const applyTemplate = (template: string, vars: TemplateVars) => {
  const values: Record<string, string> = {
    ...vars,
    // Гос. номер подставляется в скобках и только если он заполнен
    plateNumber: vars.plateNumber ? ` (${vars.plateNumber})` : '',
  };
  // Неизвестный плейсхолдер остаётся в тексте как есть — как и раньше
  return template.replace(PLACEHOLDER, (match, key: string) => values[key] ?? match);
};

/**
 * Типы, которые отправляются не более одного раза за всю жизнь записи.
 * Запрос отзыва уходит после закрытия сделки, а сделку можно закрывать
 * и редактировать многократно — клиент не должен получить его дважды.
 */
const ONCE_PER_RECORD: SmsType[] = ['REVIEW_REQUEST'];

/** Запрос отзыва уходит не сразу при закрытии сделки, а через 15 минут */
export const REVIEW_REQUEST_DELAY_MS = 15 * 60 * 1000;
// Сделки, закрытые раньше, не догоняем: после долгого простоя сервера или включения SMS
// клиенты, давно уехавшие из сервиса, запрос отзыва не получают
const REVIEW_REQUEST_WINDOW_MS = 3 * 60 * 60 * 1000;

// Проверка ещё идёт (sms.by отвечает долго) — следующая не стартует, чтобы не отправить дважды
let reviewCheckRunning = false;
let reminderCheckRunning = false;

const failureThrottle = createThrottle();

/** SMS клиенту не ушло — пуш менеджерам: в карточке записи ошибку можно не заметить */
function notifyFailure(error: string, recordId: string, clientName: string) {
  const { key, everyMs, title, body, url } = smsFailureNotice(error, recordId, clientName);
  if (!failureThrottle.allow(key, everyMs)) return;
  pushInBackground(() => pushService.sendToRole(ROLES.MANAGER, { title, body, url, tag: `sms-failed-${key}` }));
}

export type SendResult = 'sent' | 'failed' | 'skipped' | 'disabled';

export const smsService = {
  async sendForRecord(recordId: string, type: SmsType): Promise<SendResult> {
    try {
      const settings = await prisma.smsSettings.findFirst();
      if (!settings?.enabled || !settings.token) return 'disabled';

      if (ONCE_PER_RECORD.includes(type)) {
        const already = await prisma.smsLog.findFirst({
          where: { recordId, type, status: 'sent' },
          select: { id: true },
        });
        if (already) return 'skipped';
      }

      const record = await prisma.record.findUnique({
        where: { id: recordId },
        include: { client: true, car: true, items: { include: { service: true } } },
      });
      if (!record) return 'failed';

      const companyCfg = await prisma.companySettings.findFirst();
      const templateMap = {
        ON_CREATE: settings.onCreateTemplate,
        REMINDER: settings.reminderTemplate,
        CAR_READY: settings.carReadyTemplate,
        RESCHEDULED: settings.rescheduleTemplate,
        REVIEW_REQUEST: settings.reviewRequestTemplate,
      };
      const template = templateMap[type];
      const services = record.items.map(i => i.service.name).join(', ');
      const message = applyTemplate(template, {
        clientName: record.client.name,
        date: formatDate(record.scheduledAt),
        time: formatTime(record.scheduledAt),
        carBrand: record.car.brand,
        carModel: record.car.model,
        plateNumber: record.car.plateNumber || '',
        companyName: companyCfg?.name || '',
        services,
        // Код создаётся только если в шаблоне есть ссылка (у старых записей его может не быть)
        link: template.includes('{{link}}') ? await publicRecordService.linkFor(record) : '',
      });

      const phone = record.client.phone;
      let status = 'sent';
      let externalId: string | null = null;
      let error: string | null = null;

      try {
        externalId = await smsBy.sendQuickSMS(settings.token, phone, message, settings.alphanameId) || null;
      } catch (e) {
        status = 'failed';
        error = e instanceof Error ? e.message : String(e);
      }

      await prisma.smsLog.create({
        data: { recordId, type, phone, message, status, externalId, error },
      });
      if (error) notifyFailure(error, recordId, record.client.name);
      return status === 'sent' ? 'sent' : 'failed';
    } catch (e) {
      console.error('[SMS] sendForRecord error:', e); // eslint-disable-line no-console
      return 'failed';
    }
  },

  /** Проверка подключения: баланс + список одобренных альфа-имён. */
  async checkConnection(tokenOverride?: string) {
    const settings = await prisma.smsSettings.findFirst();
    const token = tokenOverride || settings?.token;
    if (!token) throw new Error('Не указан токен sms.by');

    const balance = await smsBy.getBalance(token);
    // Отсутствие альфа-имён — не ошибка подключения, поэтому глушим
    const alphanames = await smsBy.getAlphanames(token).catch(() => []);
    return { ...balance, alphanames };
  },

  /** Тестовая отправка на произвольный номер (в лог записей не пишется). */
  async sendTest(phone: string, message: string) {
    const settings = await prisma.smsSettings.findFirst();
    if (!settings?.token) throw new Error('Не указан токен sms.by');
    const smsId = await smsBy.sendQuickSMS(settings.token, phone, message, settings.alphanameId);
    return { smsId };
  },

  /**
   * Баланс sms.by (раз в час): упал ниже порога — SMS на номера создателей и пуш, один раз до пополнения.
   * Выключатель клиентских SMS не важен: с этого же счёта уходят коды входа
   */
  async runBalanceCheck() {
    const settings = await prisma.smsSettings.findFirst();
    if (!settings?.token) return;
    const { balance, currency } = await smsBy.getBalance(settings.token);
    const step = balanceStep(balance, settings.lowBalanceLimit, settings.lowBalanceNotifiedAt);
    if (!step) return;
    const mark = (lowBalanceNotifiedAt: Date | null) =>
      prisma.smsSettings.update({ where: { id: settings.id }, data: { lowBalanceNotifiedAt } });
    if (step === 'reset') {
      await mark(null);
      return;
    }

    // Отметка до отправки: перезапуск посреди неё не пришлёт SMS второй раз
    await mark(new Date());
    const text = lowBalanceText(balance, currency);
    pushInBackground(() => pushService.sendToCreators({
      title: 'Заканчиваются деньги на SMS', body: text, url: '/settings?tab=sms', tag: 'sms-balance',
    }));
    const creators = await prisma.serviceman.findMany({
      where: { role: ROLES.CREATOR, isDismissed: false, phone: { not: null } }, select: { phone: true },
    });
    let delivered = !creators.length;
    for (const { phone } of creators) {
      try {
        await smsBy.sendQuickSMS(settings.token, phone!, text, settings.alphanameId);
        delivered = true;
      } catch (err) {
        // Нет ответа — SMS могло уйти, второй раз не шлём
        if (err instanceof SmsByNoResponseError) delivered = true;
        logger.warn('sms: предупреждение о балансе не отправлено', { err });
      }
    }
    // Никому не ушло — попробуем через час
    if (!delivered) await mark(null);
  },

  /** Напоминание за сутки (проверка раз в 5 минут); не ушло — повторы, см. smsReminder.logic.ts */
  async runReminderCheck() {
    if (reminderCheckRunning) return;
    reminderCheckRunning = true;
    try {
      const settings = await prisma.smsSettings.findFirst();
      if (!settings?.enabled) return;

      const now = new Date();
      const records = await prisma.record.findMany({
        where: {
          status: 'ACTIVE',
          scheduledAt: { gte: new Date(now.getTime() + REMINDER_UNTIL_MS), lte: new Date(now.getTime() + REMINDER_FROM_MS) },
        },
        select: {
          id: true, scheduledAt: true, createdAt: true, scheduledChangedAt: true,
          smsLogs: { where: { type: 'REMINDER' }, select: { status: true, sentAt: true } },
        },
      });

      for (const r of records) {
        if (isReminderDue(r, now)) await smsService.sendForRecord(r.id, 'REMINDER');
      }
    } catch (e) {
      console.error('[SMS] runReminderCheck error:', e); // eslint-disable-line no-console
    } finally {
      reminderCheckRunning = false;
    }
  },

  /** Запрос отзыва по сделкам, закрытым 15 минут назад и раньше (проверка раз в минуту) */
  async runReviewRequestCheck() {
    if (reviewCheckRunning) return;
    reviewCheckRunning = true;
    try {
      const settings = await prisma.smsSettings.findFirst();
      if (!settings?.enabled) return;

      const now = Date.now();
      const records = await prisma.record.findMany({
        where: {
          status: 'CLOSED',
          deal: { closedAt: { gte: new Date(now - REVIEW_REQUEST_WINDOW_MS), lte: new Date(now - REVIEW_REQUEST_DELAY_MS) } },
          // Любая попытка (и неудачная) — не повторяем каждую минуту; повторно можно отправить вручную
          smsLogs: { none: { type: 'REVIEW_REQUEST' } },
        },
        select: { id: true },
      });

      for (const r of records) {
        await smsService.sendForRecord(r.id, 'REVIEW_REQUEST');
      }
    } catch (e) {
      console.error('[SMS] runReviewRequestCheck error:', e); // eslint-disable-line no-console
    } finally {
      reviewCheckRunning = false;
    }
  },
};

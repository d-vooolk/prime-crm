import type { Serviceman } from '@prisma/client';
import { prisma } from '../prisma/client';
import { AppError } from '../middleware/errorHandler';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { isLiteMode } from '../utils/liteMode';
import { verifyPanicPin } from '../utils/panicCrypto';
import { LITE_MODE_ROLES } from './liteMode.logic';
import { smsBy, SmsByNoResponseError } from './smsby.provider';
import { pushService } from './push.service';
import {
  CODE_TTL_MS, IP_MAX_FAILURES, PHONE_MAX_FAILURES, canSendCode, codeMatches, formatLoginPhone, generateCode, guardKey,
  hashCode, lockedUntil, loginSmsText, normalizeLoginPhone, reserveAttempt, waitText, type GuardState,
} from './phoneLogin.logic';

/**
 * Вход по номеру телефона: номер сотрудника (Serviceman.phone) или мастер-доступа (MASTER_PHONE) →
 * SMS с кодом через sms.by (токен из настроек SMS, выключатель клиентских SMS не важен) → вход.
 * 3 неверных кода на номер — вход по нему закрыт на сутки. Вместо кода из SMS подходит
 * резервный код (хеш — LOGIN_BACKUP_CODE_HASH), он тоже считается попыткой
 */

type Account = { kind: 'master' } | { kind: 'staff'; serviceman: Omit<Serviceman, 'password'> };

const HOUR_MS = 60 * 60 * 1000;
const KEEP_CODES_MS = 30 * 24 * HOUR_MS;

function parsePhone(raw: string): string {
  const phone = normalizeLoginPhone(raw);
  if (!phone) throw new AppError('Введите номер в формате +375 XX XXX-XX-XX', 400);
  return phone;
}

/** Чей номер. Уволенный и (в облегчённом режиме) не руководитель — как чужой номер */
async function findAccount(phone: string): Promise<Account | null> {
  if (env.masterPhone && normalizeLoginPhone(env.masterPhone) === phone) return { kind: 'master' };
  const serviceman = await prisma.serviceman.findUnique({ where: { phone } });
  if (!serviceman || serviceman.isDismissed) return null;
  if (await isLiteMode() && !LITE_MODE_ROLES.includes(serviceman.role ?? '')) return null;
  return { kind: 'staff', serviceman };
}

async function accountOrThrow(phone: string): Promise<Account> {
  const account = await findAccount(phone);
  if (!account) throw new AppError('Этот номер не привязан к сотруднику. Обратитесь к руководителю', 404);
  return account;
}


function lockedError(until: Date, now: number, byIp: boolean): AppError {
  return new AppError(
    byIp
      ? `Слишком много неверных кодов с этого устройства. Попробуйте через ${waitText(until, now)}`
      : `Вход по этому номеру закрыт: трижды введён неверный код. Попробуйте через ${waitText(until, now)}`,
    429,
  );
}

async function assertPhoneNotLocked(phone: string, now: number) {
  const guard = await prisma.loginGuard.findUnique({ where: { key: guardKey.phone(phone) } });
  const until = lockedUntil(guard, now);
  if (until) throw lockedError(until, now, false);
}

/**
 * Попытка засчитывается до проверки кода — под блокировкой строк, чтобы параллельные запросы
 * не проверили больше кодов, чем разрешено. Возвращает состояние счётчика номера
 */
async function reserveAttempts(phone: string, ip: string, now: number): Promise<GuardState> {
  const phoneKey = guardKey.phone(phone);
  const ipKey = guardKey.ip(ip);
  return prisma.$transaction(async (tx) => {
    // Порядок блокировок один и тот же — без взаимоблокировок
    for (const key of [ipKey, phoneKey]) {
      await tx.$executeRaw`INSERT INTO "LoginGuard" ("key") VALUES (${key}) ON CONFLICT DO NOTHING`;
    }
    const rows = await tx.$queryRaw<(GuardState & { key: string })[]>`
      SELECT "key", "failures", "lastFailureAt", "lockedUntil" FROM "LoginGuard"
      WHERE "key" IN (${ipKey}, ${phoneKey}) ORDER BY "key" FOR UPDATE`;
    const ipRow = rows.find(r => r.key === ipKey) ?? null;
    const phoneRow = rows.find(r => r.key === phoneKey) ?? null;
    const phoneLock = lockedUntil(phoneRow, now);
    if (phoneLock) throw lockedError(phoneLock, now, false);
    const ipLock = lockedUntil(ipRow, now);
    if (ipLock) throw lockedError(ipLock, now, true);

    const nextPhone = reserveAttempt(phoneRow, PHONE_MAX_FAILURES, now);
    const nextIp = reserveAttempt(ipRow, IP_MAX_FAILURES, now);
    await tx.loginGuard.update({ where: { key: phoneKey }, data: nextPhone });
    await tx.loginGuard.update({ where: { key: ipKey }, data: nextIp });
    return nextPhone;
  });
}

export interface CodeRequestResult {
  /** SMS ушло. false — код ввести всё равно можно (резервный) */
  sent: boolean;
  /** Через сколько секунд можно запросить новый код */
  retryIn: number;
  warning?: string;
}

export interface LoginResult {
  account: Account;
  byBackupCode: boolean;
}

export const phoneLoginService = {
  async requestCode(rawPhone: string, ip: string): Promise<CodeRequestResult> {
    const phone = parsePhone(rawPhone);
    const now = Date.now();
    await accountOrThrow(phone);
    await assertPhoneNotLocked(phone, now);

    const hourAgo = new Date(now - HOUR_MS);
    const [phoneSends, ipSends] = await Promise.all([
      prisma.loginCode.findMany({ where: { phone, createdAt: { gt: hourAgo } }, select: { createdAt: true } }),
      prisma.loginCode.count({ where: { ip, createdAt: { gt: hourAgo } } }),
    ]);
    const check = canSendCode(phoneSends.map(s => s.createdAt), ipSends, now);
    if (!check.ok) throw new AppError(check.error, 429, check.retryIn ? { retryIn: check.retryIn } : undefined);

    const code = generateCode();
    const row = await prisma.loginCode.create({
      data: { phone, codeHash: hashCode(phone, code), ip, expiresAt: new Date(now + CODE_TTL_MS) },
    });
    await prisma.loginCode.deleteMany({ where: { createdAt: { lt: new Date(now - KEEP_CODES_MS) } } });

    const settings = await prisma.smsSettings.findFirst();
    let error: string | null = null;
    // sms.by не ответил: SMS могло уйти — такой код принимаем
    let unknown = false;
    if (!settings?.token) {
      if (!env.isProd) {
        logger.info('SMS не настроены, код входа', { phone, code });
      } else {
        error = 'SMS не настроены';
      }
    } else {
      try {
        await smsBy.sendQuickSMS(settings.token, phone, loginSmsText(code, env.clientUrl), settings.alphanameId);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        unknown = e instanceof SmsByNoResponseError;
      }
    }
    await prisma.loginCode.update({ where: { id: row.id }, data: { sent: !error || unknown, error } });
    if (error) logger.warn('Код входа не отправлен', { phone, ip, error });

    return {
      sent: !error,
      retryIn: 60,
      ...(error && {
        warning: unknown
          ? 'Сервис SMS долго не отвечает. Код может прийти с задержкой, не придёт — запросите новый'
          : `SMS не отправлено (${error}). Попробуйте ещё раз позже`,
      }),
    };
  },

  async verify(rawPhone: string, rawCode: string, ip: string): Promise<LoginResult> {
    const phone = parsePhone(rawPhone);
    const code = rawCode.trim();
    if (!/^\d{4,6}$/.test(code)) throw new AppError('Введите код из SMS', 400);
    const account = await accountOrThrow(phone);
    const now = Date.now();
    const guard = await reserveAttempts(phone, ip, now);

    const last = await prisma.loginCode.findFirst({
      where: { phone, sent: true, used: false, expiresAt: { gt: new Date(now) } },
      orderBy: { createdAt: 'desc' },
    });
    const bySms = !!last && codeMatches(phone, code, last.codeHash);
    const byBackupCode = !bySms && !!env.loginBackupCodeHash && verifyPanicPin(code, env.loginBackupCodeHash);

    if (!bySms && !byBackupCode) {
      const left = Math.max(0, PHONE_MAX_FAILURES - guard.failures);
      logger.warn('Неверный код входа', { phone, ip, attemptsLeft: left });
      throw new AppError(
        left > 0
          ? `Неверный код. Осталось попыток: ${left}`
          : 'Неверный код. Вход по этому номеру закрыт на сутки',
        401,
      );
    }

    if (last && bySms) await prisma.loginCode.update({ where: { id: last.id }, data: { used: true } });
    await prisma.loginGuard.deleteMany({ where: { key: guardKey.phone(phone) } });
    // Удачный вход попыткой IP не считается: иначе общий Wi-Fi закрылся бы после 20 обычных входов
    await prisma.$executeRaw`
      UPDATE "LoginGuard" SET "failures" = GREATEST("failures" - 1, 0),
        "lockedUntil" = CASE WHEN "failures" - 1 < ${IP_MAX_FAILURES} THEN NULL ELSE "lockedUntil" END
      WHERE "key" = ${guardKey.ip(ip)}`;

    const name = account.kind === 'master' ? 'мастер-доступ' : account.serviceman.name;
    if (byBackupCode) {
      logger.warn('Вход по резервному коду', { phone, ip, name });
      pushService.sendToCreators({
        title: 'Вход по резервному коду',
        body: `${name}, ${formatLoginPhone(phone)}`,
        tag: 'backup-login',
      }).catch(e => logger.error('Пуш о входе по резервному коду не ушёл', { error: String(e) }));
    } else {
      logger.info('Вход по номеру', { phone, name });
    }
    return { account, byBackupCode };
  },
};

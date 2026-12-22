import crypto from 'crypto';

/** Вход по номеру телефона с кодом из SMS — чистая логика (services/phoneLogin.service.ts) */

export const CODE_LENGTH = 6;
export const CODE_TTL_MS = 10 * 60 * 1000;
/** Новый код на тот же номер — не раньше чем через минуту */
export const RESEND_AFTER_MS = 60 * 1000;
export const PHONE_CODES_PER_HOUR = 5;
export const IP_CODES_PER_HOUR = 15;

/** Неверных кодов на номер — потом вход по нему закрыт на сутки */
export const PHONE_MAX_FAILURES = 3;
/** С одного IP (в мастерской он у всех общий) — больше, но тоже с блокировкой на сутки */
export const IP_MAX_FAILURES = 20;
export const LOCK_MS = 24 * 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;

/**
 * Номер → 375XXXXXXXXX. Принимает +375 29 123-45-67, 80291234567 и 291234567.
 * Не белорусский мобильный формат — null
 */
export function normalizeLoginPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  let phone = digits;
  if (digits.startsWith('80') && digits.length === 11) phone = `375${digits.slice(2)}`;
  else if (digits.length === 9) phone = `375${digits}`;
  return /^375\d{9}$/.test(phone) ? phone : null;
}

/** 375291234567 → +375 (29) 123-45-67 */
export function formatLoginPhone(phone: string): string {
  const m = /^375(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  return m ? `+375 (${m[1]}) ${m[2]}-${m[3]}-${m[4]}` : phone;
}

export function generateCode(): string {
  return String(crypto.randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');
}

/**
 * Текст SMS. Последняя строка «@домен #код» — формат кодов, привязанных к сайту: iPhone
 * предлагает код над клавиатурой, Android (WebOTP) подставляет его в поле сам. Домен — CRM
 */
export function loginSmsText(code: string, clientUrl: string): string {
  let host = '';
  try { host = new URL(clientUrl).hostname; } catch { /* без домена — просто код */ }
  const text = `Код входа в Prime CRM: ${code}`;
  return host && host !== 'localhost' ? `${text}\n\n@${host} #${code}` : text;
}

/** Хеш кода привязан к номеру — один и тот же код для разных номеров даёт разные хеши */
export function hashCode(phone: string, code: string): string {
  return crypto.createHash('sha256').update(`${phone}:${code.trim()}`).digest('hex');
}

export function codeMatches(phone: string, code: string, storedHash: string): boolean {
  const a = Buffer.from(hashCode(phone, code), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export type SendCheck = { ok: true } | { ok: false; error: string; retryIn?: number };

/**
 * Можно ли отправить ещё один код. phoneSends — время отправок на номер за последний час,
 * ipSends — число отправок с IP за час
 */
export function canSendCode(phoneSends: Date[], ipSends: number, now: number): SendCheck {
  const recent = phoneSends.filter(d => now - d.getTime() < HOUR_MS);
  const last = Math.max(0, ...recent.map(d => d.getTime()));
  if (last && now - last < RESEND_AFTER_MS) {
    const retryIn = Math.ceil((RESEND_AFTER_MS - (now - last)) / 1000);
    return { ok: false, error: `Код уже отправлен. Новый — через ${retryIn} с`, retryIn };
  }
  if (recent.length >= PHONE_CODES_PER_HOUR) {
    return { ok: false, error: 'Слишком много кодов на этот номер. Попробуйте через час' };
  }
  if (ipSends >= IP_CODES_PER_HOUR) {
    return { ok: false, error: 'Слишком много запросов кода. Попробуйте позже' };
  }
  return { ok: true };
}

export interface GuardState {
  failures: number;
  lastFailureAt: Date | null;
  lockedUntil: Date | null;
}

/** Блокировка ещё действует? */
export function lockedUntil(state: GuardState | null, now: number): Date | null {
  return state?.lockedUntil && state.lockedUntil.getTime() > now ? state.lockedUntil : null;
}

/**
 * Попытка ввода кода. Считается заранее — до проверки кода: иначе параллельные запросы
 * прошли бы проверку блокировки все разом. Удачный вход потом сбрасывает счётчик номера.
 * Неудачи старше суток и закончившаяся блокировка забываются — счёт заново
 */
export function reserveAttempt(state: GuardState | null, max: number, now: number): GuardState {
  const expired = !state
    || (state.lastFailureAt && now - state.lastFailureAt.getTime() > LOCK_MS)
    || (state.lockedUntil && state.lockedUntil.getTime() <= now);
  const failures = (expired ? 0 : state!.failures) + 1;
  return {
    failures,
    lastFailureAt: new Date(now),
    lockedUntil: failures >= max ? new Date(now + LOCK_MS) : null,
  };
}

/** «Попробуйте через 23 ч» / «через 15 мин» */
export function waitText(until: Date, now: number): string {
  const minutes = Math.max(1, Math.ceil((until.getTime() - now) / 60000));
  return minutes >= 60 ? `${Math.ceil(minutes / 60)} ч` : `${minutes} мин`;
}

/** Ключи счётчиков неверных кодов */
export const guardKey = {
  phone: (phone: string) => `phone:${phone}`,
  ip: (ip: string) => `ip:${ip}`,
};

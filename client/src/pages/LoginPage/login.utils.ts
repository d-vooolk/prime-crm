/** Номер по маске +375 (XX) XXX-XX-XX набран целиком: 375 и ещё 9 цифр */
export function isFullPhone(masked: string): boolean {
  return /^375\d{9}$/.test(masked.replace(/\D/g, ''));
}

/** Только цифры, не длиннее кода */
export function normalizeCode(raw: string, length: number): string {
  return raw.replace(/\D/g, '').slice(0, length);
}

/**
 * Имя для приветствия: «Иванов Иван Иванович» → «Иван» (ФИО — фамилия первой),
 * одно слово — как есть
 */
export function greetingName(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  return words.length >= 2 ? words[1] : (words[0] ?? '');
}

// WebOTP (Chrome на Android) — в типах TypeScript его нет
interface OtpCredential extends Credential { code: string }
type OtpRequest = CredentialRequestOptions & { otp: { transport: string[] } };

/**
 * Код из SMS через WebOTP: Android сам предлагает подставить код из SMS вида «@домен #код».
 * Нет поддержки или пользователь отказался — null. На iPhone код из такого SMS
 * подсказывается над клавиатурой (autocomplete="one-time-code")
 */
export async function readSmsCode(signal: AbortSignal): Promise<string | null> {
  if (typeof window === 'undefined' || !('OTPCredential' in window)) return null;
  try {
    const options: OtpRequest = { otp: { transport: ['sms'] }, signal };
    const credential = await navigator.credentials.get(options) as OtpCredential | null;
    return credential?.code ?? null;
  } catch {
    return null;
  }
}

/** Экранная клавиатура открыта: видимая область заметно ниже окна */
const keyboardOpen = () => {
  const vv = window.visualViewport;
  return !!vv && window.innerHeight - vv.height > 120;
};

/**
 * Ждёт, пока экранная клавиатура уедет (после blur), но не дольше maxMs.
 * Без клавиатуры (компьютер) — сразу
 */
export function waitKeyboardClosed(maxMs = 700): Promise<void> {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!vv || !keyboardOpen()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      vv.removeEventListener('resize', onResize);
      clearTimeout(timer);
      // Ещё кадр-другой: страница успевает вернуться на место
      setTimeout(resolve, 120);
    };
    const onResize = () => { if (!keyboardOpen()) done(); };
    const timer = setTimeout(done, maxMs);
    vv.addEventListener('resize', onResize);
  });
}

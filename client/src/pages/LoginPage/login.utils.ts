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

// Буквы, которые на номерах пишут то кириллицей, то латиницей
export const PLATE_CYR = 'АВЕКМНОРСТХУІ';
export const PLATE_LAT = 'ABEKMHOPCTXYI';

/** Приводит госномер к виду для сравнения: верхний регистр, латиница, только буквы и цифры. */
export function normalizePlate(value: string): string {
  let out = '';
  for (const ch of value.toUpperCase()) {
    const i = PLATE_CYR.indexOf(ch);
    out += i >= 0 ? PLATE_LAT[i] : ch;
  }
  return out.replace(/[^0-9A-ZА-ЯЁ]/g, '');
}

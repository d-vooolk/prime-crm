/**
 * Раздел «Нейросеть»: прайс стёкол поставщика и вопросы на разбор (services/aiKnowledge.service.ts).
 * Здесь — только чистые функции.
 */

export interface GlassRow {
  name: string;
  stock: number;
  priceUsd: number;
}

/** Строк в прайсе стёкол не больше — защита от вставки не той таблицы */
export const GLASS_MAX_ROWS = 5000;
/** Сколько строк прайса отдать боту на один поиск */
export const GLASS_SEARCH_LIMIT = 20;

/**
 * Таблица, скопированная из Excel (ячейки через табуляцию): название, остаток, цена в $ за сторону.
 * Строки без названия или цены (заголовки, пустые) пропускаются
 */
export function parseGlassTable(text: string): GlassRow[] {
  const rows: GlassRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split('\t').map(c => c.trim());
    const name = cells[0]?.replace(/\s+/g, ' ');
    if (!name || cells.length < 3) continue;
    const stock = toNumber(cells[1]);
    const price = toNumber(cells[2]);
    if (price === null || price <= 0) continue;
    rows.push({ name, stock: stock !== null && stock > 0 ? Math.floor(stock) : 0, priceUsd: price });
  }
  return rows;
}

function toNumber(cell: string | undefined): number | null {
  if (!cell) return null;
  const v = Number(cell.replace(/\s|\$/g, '').replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}

/**
 * Нейросеть продаёт по прайсу только стёкла: световоды берутся только из магазина vdf.by, крышки
 * (корпуса) фар не продаются
 */
export function isGlassRow(name: string): boolean {
  return !/СВЕТОВОД|КРЫШК|КОРПУС/i.test(name);
}

/** Цена для клиента за одну сторону: (цена поставщика + наценка) $ по курсу, целыми рублями */
export function glassClientPrice(priceUsd: number, markupUsd: number, usdRate: number): number {
  return Math.round((priceUsd + markupUsd) * usdRate);
}

/** Сторона по окончанию названия: «…-L» / «…-R» (в прайсе бывают пробелы: «…)- R») */
export function glassSide(name: string): 'L' | 'R' | null {
  const m = /[-\s]([LR])\s*$/i.exec(name) ?? /(?:^|[\s-])(ЛЕВАЯ|ПРАВАЯ)\s*$/i.exec(name);
  if (!m) return null;
  const s = m[1].toUpperCase();
  return s === 'L' || s === 'ЛЕВАЯ' ? 'L' : 'R';
}

const tokens = (s: string) =>
  s.toUpperCase().replace(/Ё/g, 'Е').split(/[^0-9A-ZА-Я]+/).filter(t => t.length > 0);

/**
 * Поиск по прайсу: слова запроса ищутся в названии («BMW E60» → BMW-5-E60-…). Сначала строки, где
 * нашлись все слова; если таких нет — где нашлось больше всего (но не меньше двух слов)
 */
export function searchGlass<T extends { name: string }>(rows: T[], query: string, limit = GLASS_SEARCH_LIMIT): T[] {
  const words = [...new Set(tokens(query))];
  if (!words.length) return [];
  const scored = rows.map(row => {
    const name = tokens(row.name);
    const score = words.filter(w => name.some(t => t === w || (w.length >= 3 && t.startsWith(w)))).length;
    return { row, score };
  });
  const best = Math.max(0, ...scored.map(s => s.score));
  if (best < Math.min(2, words.length)) return [];
  return scored.filter(s => s.score === best).slice(0, limit).map(s => s.row);
}

/** Ответ на вопрос — новым абзацем в конец «Знаний и правил» */
export function appendKnowledge(instructions: string, text: string): string {
  const add = text.trim();
  if (!add) return instructions;
  const base = instructions.trimEnd();
  return base ? `${base}\n\n${add}` : add;
}

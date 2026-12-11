/**
 * Разбор потока Server-Sent Events, пришедшего кусками: события разделены пустой строкой,
 * данные — в строках «data: …», строки с «:» в начале — пинги. Неполный хвост возвращается
 * в rest и дописывается к следующему куску
 */
export function parseSse(buffer: string): { data: string[]; rest: string } {
  const normalized = buffer.replace(/\r\n?/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const data: string[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, ''));
    if (lines.length) data.push(lines.join('\n'));
  }
  return { data, rest };
}

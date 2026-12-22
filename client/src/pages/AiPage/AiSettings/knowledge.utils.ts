/**
 * Пока правили «Знания и правила», их дополнили на сервере (ответ из «Вопросов» дописывается в конец):
 * новое — в конец своего текста. null — изменили не только конец, сами не соединяем
 */
export function mergeKnowledge(base: string, mine: string, saved: string): string | null {
  const start = base.trimEnd();
  if (!saved.startsWith(start)) return null;
  const added = saved.slice(start.length).trim();
  return added ? `${mine.trimEnd()}\n\n${added}` : mine;
}

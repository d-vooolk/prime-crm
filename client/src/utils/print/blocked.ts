/**
 * Браузер не дал открыть окно печати: Safari и iPhone блокируют его, если с нажатия прошло время
 * (акт после закрытия сделки открывается через пару секунд). Приложение показывает сообщение с кнопкой
 * «Печать» (components/PrintBlockedNotice) — по прямому нажатию окно откроется.
 */
type Listener = (retry: () => void) => void;

let listener: Listener | null = null;

export function onPrintBlocked(next: Listener): () => void {
  listener = next;
  return () => { if (listener === next) listener = null; };
}

export function printBlocked(retry: () => void): void {
  if (!listener) throw new Error('Браузер заблокировал окно печати — разрешите всплывающие окна для CRM');
  listener(retry);
}

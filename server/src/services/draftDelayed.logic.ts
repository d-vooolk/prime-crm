import type { AiMessagePart } from './instagramAi.logic';

/** Отложенные части черновика в InstagramContact.draftDelayed */
export interface DraftDelayed {
  parts: AiMessagePart[];
  /** Когда ушла первая часть: клиент написал позже — остальное уже не к месту */
  since: string;
  sendAt: string;
  /** Менеджер, который отправил черновик, — автор и отложенных частей */
  by: string;
  /** Не ушло: само больше не отправляется, менеджер видит «Повторить» */
  failed?: boolean;
}

/** Сервер лежал дольше — сам уже не отправляем, решает менеджер */
export const DRAFT_DELAYED_MAX_LATE_MS = 10 * 60 * 1000;

export function asDraftDelayed(value: unknown): DraftDelayed | null {
  const d = value as DraftDelayed | null | undefined;
  return d && Array.isArray(d.parts) && d.parts.length ? d : null;
}

/** Что уходит сейчас (первая часть и следующие за ней без паузы) и что ждёт дальше */
export function takeReadyParts(parts: AiMessagePart[]): { ready: AiMessagePart[]; rest: AiMessagePart[] } {
  const next = parts.findIndex((p, i) => i > 0 && p.delayMs > 0);
  return next === -1 ? { ready: parts, rest: [] } : { ready: parts.slice(0, next), rest: parts.slice(next) };
}

/** После перезапуска сервера: через сколько отправить; null — слишком поздно */
export function resumeDelay(sendAt: string, now: Date): number | null {
  const late = now.getTime() - new Date(sendAt).getTime();
  return late > DRAFT_DELAYED_MAX_LATE_MS ? null : Math.max(1000, -late);
}

/** Для «Директа»: тексты и время отправки */
export function draftDelayedView(value: unknown) {
  const d = asDraftDelayed(value);
  return d && { texts: d.parts.map(p => p.text), sendAt: d.sendAt, failed: !!d.failed };
}

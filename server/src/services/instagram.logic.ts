import crypto from 'crypto';

/**
 * Вебхук Instagram (приложение Meta с единым входом): Meta шлёт POST с телом JSON и
 * подписью X-Hub-Signature-256 = sha256=<HMAC тела секретом приложения>.
 */

/**
 * Подпись сверяется с каждым секретом из списка: у приложения Meta два секрета (приложения и
 * Instagram), и в документации не всегда ясно, каким подписан вебхук
 */
export function verifySignature(rawBody: Buffer, header: string | undefined, secrets: string[]): boolean {
  if (!header?.startsWith('sha256=') || !secrets.length) return false;
  const given = Buffer.from(header.slice('sha256='.length), 'hex');
  return secrets.some(secret => {
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

export interface IgAttachment {
  type: string;
  /** Ссылка Meta на файл — временная, файлы нужно скачать, пока она жива */
  url: string | null;
}

export type IgEvent =
  | {
    kind: 'message';
    mid: string;
    /** Собеседник — Instagram-scoped id клиента, по нему собирается диалог */
    igUserId: string;
    /** Написали мы (бот, CRM или приложение Instagram), а не клиент */
    fromUs: boolean;
    text: string | null;
    attachments: IgAttachment[];
    sentAt: Date;
  }
  | { kind: 'deleted'; mid: string }
  /** Клиент прочитал наши сообщения: mid — последнее прочитанное (бывает пустым), at — когда */
  | { kind: 'seen'; igUserId: string; mid: string | null; at: Date };

interface RawMessaging {
  sender?: { id?: string };
  recipient?: { id?: string };
  // В настоящих событиях — миллисекунды числом, в тестовых из кабинета Meta — секунды строкой
  timestamp?: number | string;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    attachments?: { type?: string; payload?: { url?: string } }[];
  };
  // Прочитано (подписка messaging_seen)
  read?: { mid?: string; watermark?: number };
}

function toDate(ts: number | string | undefined): Date {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return new Date();
  return new Date(n < 1e12 ? n * 1000 : n);
}

/**
 * Сообщения и «прочитано» из тела вебхука. Остальное (реакции, правки) пока не нужно — пропускаем,
 * как и всё, что пришло не в том виде: из-за одного кривого события не теряем остальные
 */
export function parseWebhook(body: unknown): IgEvent[] {
  const root = body as {
    object?: string;
    entry?: { messaging?: RawMessaging[]; changes?: { field?: string; value?: RawMessaging }[] }[];
  } | null;
  if (root?.object !== 'instagram' || !Array.isArray(root.entry)) return [];
  const events: IgEvent[] = [];
  for (const entry of root.entry) {
    // Настоящие сообщения приходят в messaging, кнопка «Тестировать» в кабинете Meta шлёт их в changes
    const fromChanges = (Array.isArray(entry?.changes) ? entry.changes : [])
      .filter(c => (c?.field === 'messages' || c?.field === 'messaging_seen') && c.value)
      .map(c => c.value!);
    for (const m of [...(Array.isArray(entry?.messaging) ? entry.messaging : []), ...fromChanges]) {
      if (m?.read && m.sender?.id) {
        events.push({ kind: 'seen', igUserId: m.sender.id, mid: m.read.mid ?? null, at: toDate(m.read.watermark ?? m.timestamp) });
        continue;
      }
      const msg = m?.message;
      if (!msg?.mid) continue;
      if (msg.is_deleted) {
        events.push({ kind: 'deleted', mid: msg.mid });
        continue;
      }
      const fromUs = msg.is_echo === true;
      const igUserId = fromUs ? m.recipient?.id : m.sender?.id;
      if (!igUserId) continue;
      events.push({
        kind: 'message',
        mid: msg.mid,
        igUserId,
        fromUs,
        text: msg.text ?? null,
        attachments: (msg.attachments ?? []).map(a => ({ type: a?.type ?? 'unknown', url: a?.payload?.url ?? null })),
        sentAt: toDate(m.timestamp),
      });
    }
  }
  return events;
}

// ─── Ответы из CRM ─────────────────────────────────

/** Предел Meta на текст одного сообщения */
export const IG_MESSAGE_MAX = 1000;

const HOUR = 60 * 60 * 1000;
/** Обычный ответ — в течение суток после последнего сообщения клиента */
export const IG_STANDARD_WINDOW_MS = 24 * HOUR;
/** Ответ живого сотрудника (метка HUMAN_AGENT) — до 7 дней */
export const IG_HUMAN_AGENT_WINDOW_MS = 7 * 24 * HOUR;

/**
 * Можно ли ответить и как. Первым писать нельзя: окно открывает сообщение клиента.
 * open — обычный ответ, humanAgent — с меткой HUMAN_AGENT, closed — Instagram не примет
 */
export type IgReplyWindow = 'open' | 'humanAgent' | 'closed';

export function replyWindow(lastIncomingAt: Date | null, now: Date = new Date()): IgReplyWindow {
  if (!lastIncomingAt) return 'closed';
  const age = now.getTime() - lastIncomingAt.getTime();
  if (age <= IG_STANDARD_WINDOW_MS) return 'open';
  if (age <= IG_HUMAN_AGENT_WINDOW_MS) return 'humanAgent';
  return 'closed';
}

/** Тело POST /{ig-account}/messages */
export function sendMessageBody(igUserId: string, text: string, window: Exclude<IgReplyWindow, 'closed'>) {
  return {
    recipient: { id: igUserId },
    message: { text },
    ...(window === 'humanAgent' ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } : {}),
  };
}

/** Текст ошибки из ответа Graph API: { error: { message, error_user_msg } } */
/**
 * Запрос к Meta оборвался на уровне сети, а не по таймауту: чаще всего Node взял из пула соединение,
 * которое Meta уже закрыла. GET Node повторяет сам, POST (отправку ответа) — нет; тогда пробуем ещё раз
 */
export function isRetryableFetchError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return false;
  return err instanceof TypeError && err.message === 'fetch failed';
}

/** Код причины сетевой ошибки fetch (ECONNRESET, UND_ERR_SOCKET…) — для журнала */
export function fetchErrorCause(err: unknown): string | null {
  const cause = err instanceof Error ? (err as Error & { cause?: unknown }).cause : null;
  if (!cause || typeof cause !== 'object') return null;
  const { code, message } = cause as { code?: unknown; message?: unknown };
  return typeof code === 'string' ? code : typeof message === 'string' ? message : null;
}

export function graphErrorMessage(body: unknown): string | null {
  const err = (body as { error?: { message?: unknown; error_user_msg?: unknown } } | null)?.error;
  const msg = typeof err?.error_user_msg === 'string' && err.error_user_msg
    ? err.error_user_msg
    : typeof err?.message === 'string' ? err.message : null;
  return msg?.trim() || null;
}

/**
 * Эхо и ответ из CRM — одно сообщение: у Meta id отправки и mid эха разные, поэтому сверяются
 * собеседник (выбран запросом), текст и время. Окно с запасом на задержку вебхука
 */
export const IG_ECHO_MATCH_MS = 2 * 60 * 1000;

export function matchSentEcho<T extends { text: string | null; sentAt: Date }>(
  candidates: T[],
  echo: { text: string | null; sentAt: Date },
): T | null {
  const near = candidates
    .filter(c => c.text === echo.text && Math.abs(c.sentAt.getTime() - echo.sentAt.getTime()) <= IG_ECHO_MATCH_MS)
    .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  // Два одинаковых ответа подряд — эхо по порядку: первое забирает самый ранний
  return near[0] ?? null;
}

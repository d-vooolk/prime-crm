import crypto from 'crypto';

/**
 * Вебхук Instagram (Instagram API с входом через Instagram): Meta шлёт POST с телом JSON и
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
  | { kind: 'deleted'; mid: string };

interface RawMessaging {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    attachments?: { type?: string; payload?: { url?: string } }[];
  };
}

/**
 * Сообщения из тела вебхука. Остальное (прочитано, реакции, правки) пока не нужно — пропускаем,
 * как и всё, что пришло не в том виде: из-за одного кривого события не теряем остальные
 */
export function parseWebhook(body: unknown): IgEvent[] {
  const root = body as { object?: string; entry?: { messaging?: RawMessaging[] }[] } | null;
  if (root?.object !== 'instagram' || !Array.isArray(root.entry)) return [];
  const events: IgEvent[] = [];
  for (const entry of root.entry) {
    for (const m of Array.isArray(entry?.messaging) ? entry.messaging : []) {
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
        sentAt: new Date(typeof m.timestamp === 'number' ? m.timestamp : Date.now()),
      });
    }
  }
  return events;
}

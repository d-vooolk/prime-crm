import { Prisma } from '@prisma/client';
import { AppError } from '../middleware/errorHandler';
import { prisma } from '../prisma/client';
import { liveEvents } from '../utils/liveEvents';
import { logger } from '../utils/logger';
import { asDraftDelayed, DraftDelayed, resumeDelay, takeReadyParts } from './draftDelayed.logic';
import { AiMessagePart, splitForInstagram } from './instagramAi.logic';
import { instagramService } from './instagram.service';

/**
 * Отложенная часть черновика нейросети («Вас записать?» через 30 с после цены), который отправил менеджер.
 * Ждёт здесь, а не в браузере: менеджер может уйти в другой диалог или закрыть CRM. Клиент ответил —
 * отменяется. Хранится в InstagramContact.draftDelayed — перезапуск сервера её не теряет.
 * От режима нейросети не зависит: отправку начал человек. Отложенное «Автоответа» — instagramAi.service.ts
 */

const timers = new Map<string, NodeJS.Timeout>();

const publish = (igUserId: string) => liveEvents.publish({ type: 'instagram', igUserId });

function clearTimer(igUserId: string) {
  clearTimeout(timers.get(igUserId));
  timers.delete(igUserId);
}

function arm(igUserId: string, delayMs: number) {
  clearTimer(igUserId);
  timers.set(igUserId, setTimeout(() => {
    timers.delete(igUserId);
    fire(igUserId).catch(err => logger.error('instagram: отложенная часть черновика не отправлена', { err, igUserId }));
  }, delayMs));
}

async function save(igUserId: string, delayed: DraftDelayed) {
  const value = delayed as unknown as Prisma.InputJsonValue;
  await prisma.instagramContact.upsert({
    where: { igUserId }, create: { igUserId, draftDelayed: value }, update: { draftDelayed: value },
  });
}

/** Забрать из базы: таймер, «Сейчас» и отмена могут совпасть — отправит или отменит только один */
async function take(igUserId: string): Promise<DraftDelayed | null> {
  clearTimer(igUserId);
  return prisma.$transaction(async tx => {
    const [row] = await tx.$queryRaw<{ draftDelayed: unknown }[]>`
      SELECT "draftDelayed" FROM "InstagramContact" WHERE "igUserId" = ${igUserId} FOR UPDATE`;
    const delayed = asDraftDelayed(row?.draftDelayed);
    if (delayed) await tx.instagramContact.update({ where: { igUserId }, data: { draftDelayed: Prisma.DbNull } });
    return delayed;
  });
}

async function clientWroteAfter(igUserId: string, since: string) {
  return !!await prisma.instagramMessage.findFirst({
    where: { igUserId, fromUs: false, sentAt: { gt: new Date(since) } }, select: { id: true },
  });
}

/** Отправить готовые части; остальные — снова ждать. Не ушло — остаётся в диалоге с «Повторить» */
async function deliver(igUserId: string, delayed: DraftDelayed) {
  const { ready, rest } = takeReadyParts(delayed.parts);
  const chunks = ready.flatMap(p => splitForInstagram(p.text));
  let sent = 0;
  try {
    for (const chunk of chunks) {
      await instagramService.send(igUserId, chunk, { name: delayed.by });
      sent++;
    }
  } catch (err) {
    const left = chunks.slice(sent).map(text => ({ text, delayMs: 0 }));
    await save(igUserId, { ...delayed, parts: [...left, ...rest], failed: true });
    publish(igUserId);
    throw err;
  }
  if (!rest.length) return;
  await save(igUserId, {
    ...delayed, parts: rest, failed: false, sendAt: new Date(Date.now() + rest[0].delayMs).toISOString(),
  });
  arm(igUserId, rest[0].delayMs);
  publish(igUserId);
}

async function fire(igUserId: string) {
  const delayed = await take(igUserId);
  if (!delayed) return;
  if (await clientWroteAfter(igUserId, delayed.since)) {
    publish(igUserId);
    return;
  }
  await deliver(igUserId, delayed);
}

export const draftDelayedService = {
  /** afterId — первая отправленная часть этого черновика. false — клиент уже ответил, ждать нечего */
  async schedule(igUserId: string, parts: AiMessagePart[], afterId: string, by: string): Promise<{ scheduled: boolean }> {
    const after = await prisma.instagramMessage.findFirst({ where: { id: afterId, igUserId, fromUs: true }, select: { sentAt: true } });
    if (!after) throw new AppError('Сообщение не найдено', 404);
    const since = after.sentAt.toISOString();
    if (await clientWroteAfter(igUserId, since)) return { scheduled: false };
    const delayMs = parts[0].delayMs;
    await save(igUserId, { parts, since, by, sendAt: new Date(Date.now() + delayMs).toISOString() });
    arm(igUserId, delayMs);
    publish(igUserId);
    return { scheduled: true };
  },

  /** «Сейчас» и «Повторить» */
  async sendNow(igUserId: string) {
    const delayed = await take(igUserId);
    if (!delayed) throw new AppError('Сообщение уже отправлено или отменено', 409);
    await deliver(igUserId, delayed);
  },

  /** «Отменить» или клиент ответил */
  async cancel(igUserId: string) {
    if (await take(igUserId)) publish(igUserId);
  },

  /** После перезапуска сервера: доотсчитать; опоздали — пусть решит менеджер */
  async recover() {
    const waiting = await prisma.instagramContact.findMany({
      where: { draftDelayed: { not: Prisma.DbNull } }, select: { igUserId: true, draftDelayed: true },
    });
    for (const c of waiting) {
      const delayed = asDraftDelayed(c.draftDelayed);
      if (!delayed || delayed.failed) continue;
      const delay = resumeDelay(delayed.sendAt, new Date());
      if (delay === null) await save(c.igUserId, { ...delayed, failed: true });
      else arm(c.igUserId, delay);
    }
  },
};

import { Prisma } from '@prisma/client';
import { prisma } from '../prisma/client';
import { isLiteMode } from '../utils/liteMode';
import { logger } from '../utils/logger';
import { IgEvent } from './instagram.logic';

/**
 * Переписка в Instagram Direct: вебхук Meta складывает сообщения в InstagramMessage.
 * Отвечать пока нечем — это следующий шаг (бот); сейчас копится история диалогов.
 */
export const instagramService = {
  async saveEvents(events: IgEvent[]) {
    // После тревожной кнопки клиентские данные не копим: Meta получает 200, сообщение не сохраняется
    if (!events.length || await isLiteMode()) return;
    for (const e of events) {
      if (e.kind === 'deleted') {
        await prisma.instagramMessage.deleteMany({ where: { mid: e.mid } });
        continue;
      }
      // Meta повторяет доставку, если ответ задержался, — тот же mid не записываем второй раз
      await prisma.instagramMessage.upsert({
        where: { mid: e.mid },
        update: {},
        create: {
          mid: e.mid,
          igUserId: e.igUserId,
          fromUs: e.fromUs,
          text: e.text,
          attachments: e.attachments.length ? (e.attachments as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          sentAt: e.sentAt,
        },
      });
    }
    logger.info('instagram: сообщения сохранены', { count: events.length });
  },
};

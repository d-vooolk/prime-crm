import { AppError } from '../middleware/errorHandler';
import { prisma } from '../prisma/client';

/** Быстрые ответы «Директа»: заготовки текста, общие для всех менеджеров */
export const instagramQuickRepliesService = {
  list() {
    return prisma.instagramQuickReply.findMany({ orderBy: { title: 'asc' } });
  },

  create(data: { title: string; text: string }, userName: string) {
    return prisma.instagramQuickReply.create({ data: { ...data, createdByName: userName } });
  },

  async update(id: string, data: { title: string; text: string }) {
    const { count } = await prisma.instagramQuickReply.updateMany({ where: { id }, data });
    if (!count) throw new AppError('Быстрый ответ не найден', 404);
    return prisma.instagramQuickReply.findUniqueOrThrow({ where: { id } });
  },

  async remove(id: string) {
    const { count } = await prisma.instagramQuickReply.deleteMany({ where: { id } });
    if (!count) throw new AppError('Быстрый ответ не найден', 404);
  },
};

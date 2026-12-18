import { prisma } from '../prisma/client';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import type { AuthPayload } from '../middleware/auth.middleware';
import { isLiteMode } from '../utils/liteMode';
import { LITE_MODE_ROLES } from './liteMode.logic';
import { ROLES } from '../utils/roles';
import { logger } from '../utils/logger';

/**
 * «Сменить пользователя»: Создатель (и мастер-доступ) открывает CRM под любым работающим
 * сотрудником — с его ролью и правами. В токене остаётся, кто вошёл (impersonatedBy),
 * журнал изменений подписывает действия обоими именами.
 */
export const impersonationService = {
  async target(user: AuthPayload, servicemanId: string) {
    if (user.impersonatedBy) throw new AppError('Сначала вернитесь в свой аккаунт', 400);
    if (!user.isMaster && user.id === servicemanId) throw new AppError('Это ваш аккаунт', 400);
    const s = await prisma.serviceman.findUnique({ where: { id: servicemanId } });
    if (!s || s.isDismissed) throw new AppError('Сотрудник не найден или уволен', 404);
    if (await isLiteMode() && !LITE_MODE_ROLES.includes(s.role ?? '')) {
      throw new AppError('В облегчённом режиме этот сотрудник не может войти', 400);
    }
    logger.warn('Вход под сотрудником', { by: user.name, byId: user.id, as: s.name, asId: s.id });
    return s;
  },
};

/** Тот, кто вошёл под сотрудником, по-прежнему вправе это делать (не уволен и всё ещё Создатель) */
export async function isActiveImpersonator(id: string): Promise<boolean> {
  if (id === 'master') return !!env.masterPhone;
  const s = await prisma.serviceman.findUnique({ where: { id }, select: { role: true, isDismissed: true } });
  return !!s && !s.isDismissed && s.role === ROLES.CREATOR;
}

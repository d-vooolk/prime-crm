import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma/client';
import { env } from '../config/env';
import { currentContext } from '../utils/requestContext';
import { isTokenRevoked } from '../utils/sessionRevocation';
import { isLiteMode } from '../utils/liteMode';
import { LITE_MODE_ROLES } from '../services/liteMode.logic';
import { isActiveImpersonator } from '../services/impersonation.service';

export interface AuthPayload {
  id: string;
  email: string;
  name: string;
  role?: string;
  isMaster: boolean;
  /** 'phone' — вход по номеру; токены без него (вход по email и паролю) недействительны */
  via?: 'phone';
  /** Создатель открыл CRM под этим сотрудником (Настройки → Базовые → «Сменить пользователя») */
  impersonatedBy?: { id: string; name: string };
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

/**
 * Проверка токена. Роль и имя берутся из базы, а не из токена: смена роли или увольнение
 * действуют сразу, без повторного входа. Уволенный получает 401 — клиент разлогинивает его.
 */
export const authMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Требуется авторизация' });
    return;
  }
  let payload: AuthPayload;
  try {
    payload = jwt.verify(header.slice(7), env.jwtSecret) as AuthPayload;
  } catch {
    res.status(401).json({ message: 'Сессия недействительна, войдите заново' });
    return;
  }
  try {
    // «Выйти на всех устройствах» (тревожная кнопка) — токены, выданные до этого, недействительны
    if (await isTokenRevoked((payload as AuthPayload & { iat?: number }).iat)) {
      res.status(401).json({ message: 'Сессия недействительна, войдите заново' });
      return;
    }
    if (payload.via !== 'phone') {
      res.status(401).json({ message: 'Вход теперь по номеру телефона — войдите заново' });
      return;
    }
    if (payload.isMaster) {
      // Мастер-доступ отключается вместе с MASTER_PHONE
      if (!env.masterPhone) {
        res.status(401).json({ message: 'Доступ закрыт' });
        return;
      }
      req.user = { id: payload.id, email: '', name: payload.name, isMaster: true };
    } else {
      const serviceman = await prisma.serviceman.findUnique({ where: { id: payload.id } });
      // В облегчённом режиме (после тревожной кнопки) входят только руководители
      if (!serviceman || serviceman.isDismissed || (await isLiteMode() && !LITE_MODE_ROLES.includes(serviceman.role ?? ''))) {
        res.status(401).json({ message: 'Доступ закрыт' });
        return;
      }
      req.user = {
        id: serviceman.id,
        email: serviceman.email ?? payload.email,
        name: serviceman.name,
        role: serviceman.role ?? undefined,
        isMaster: false,
      };
    }
    if (payload.impersonatedBy) {
      // Вход под сотрудником действует, пока тот, кто вошёл, остаётся Создателем
      if (!(await isActiveImpersonator(payload.impersonatedBy.id))) {
        res.status(401).json({ message: 'Вход под сотрудником больше недоступен' });
        return;
      }
      req.user.impersonatedBy = payload.impersonatedBy;
    }
    // Журнал изменений и логи узнают, кто выполняет запрос
    const ctx = currentContext();
    if (ctx) {
      ctx.userId = req.user.id;
      ctx.userName = req.user.impersonatedBy
        ? `${req.user.name} (вход: ${req.user.impersonatedBy.name})`
        : req.user.name;
    }
    next();
  } catch (e) {
    next(e);
  }
};

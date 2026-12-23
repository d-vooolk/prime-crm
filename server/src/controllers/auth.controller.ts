import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../prisma/client';
import { AppError } from '../middleware/errorHandler';
import { parse } from '../middleware/validate';
import { env } from '../config/env';
import type { AuthPayload } from '../middleware/auth.middleware';
import { isLiteMode } from '../utils/liteMode';
import { telephonyService } from '../services/telephony.service';
import { phoneLoginService } from '../services/phoneLogin.service';
import { impersonationService } from '../services/impersonation.service';

// Срок жизни токена не ограничен намеренно: сотрудники не должны входить заново каждый день.
// Роль и увольнение всё равно проверяются по базе на каждом запросе (auth.middleware).
// via: 'phone' — токен выдан входом по номеру; старые токены (вход по email и паролю) не принимаются
const signToken = (payload: Omit<AuthPayload, 'via'>) => jwt.sign({ ...payload, via: 'phone' }, env.jwtSecret);

const phone = z.string().trim().min(1, 'Введите номер телефона').max(40);
const requestCodeSchema = z.object({ phone });
const verifySchema = z.object({ phone, code: z.string().trim().min(1, 'Введите код из SMS').max(10) });
const impersonateSchema = z.object({ servicemanId: z.string().min(1).max(100) });

const MASTER_USER = { id: 'master', name: 'Администратор', email: '', isMaster: true } as const;

export const authController = {
  /** Шаг 1: номер → SMS с кодом */
  async requestCode(req: Request, res: Response) {
    const data = parse(requestCodeSchema, req.body);
    res.json({ data: await phoneLoginService.requestCode(data.phone, req.ip || 'unknown') });
  },

  /** Шаг 2: код из SMS (или резервный) → токен */
  async verify(req: Request, res: Response) {
    const data = parse(verifySchema, req.body);
    const { account } = await phoneLoginService.verify(data.phone, data.code, req.ip || 'unknown');
    const lite = await isLiteMode();
    const telephony = await telephonyService.isEnabled();
    if (account.kind === 'master') {
      res.json({ data: { token: signToken(MASTER_USER), user: { ...MASTER_USER, lite, telephony } } });
      return;
    }
    const s = account.serviceman;
    const token = signToken({ id: s.id, email: s.email ?? '', name: s.name, role: s.role || undefined, isMaster: false });
    res.json({
      data: { token, user: { id: s.id, name: s.name, email: s.email ?? '', role: s.role, isMaster: false, lite, telephony } },
    });
  },

  /** Создатель открывает CRM под сотрудником: токен сотрудника с пометкой, кто вошёл */
  async impersonate(req: Request, res: Response) {
    const { servicemanId } = parse(impersonateSchema, req.body);
    const user = req.user!;
    const s = await impersonationService.target(user, servicemanId);
    const impersonatedBy = { id: user.id, name: user.name };
    const token = signToken({
      id: s.id, email: s.email ?? '', name: s.name, role: s.role || undefined, isMaster: false, impersonatedBy,
    });
    res.json({
      data: {
        token,
        user: { id: s.id, name: s.name, email: s.email ?? '', role: s.role, isMaster: false, lite: await isLiteMode(), telephony: await telephonyService.isEnabled(), impersonatedBy },
      },
    });
  },

  /**
   * Актуальные данные пользователя из базы — клиент обновляет по ним роль и имя.
   * lite — облегчённый режим после тревожной кнопки: клиент прячет скрытые разделы.
   * telephony — включена виртуальная АТС: раздел «Звонки» и кнопки звонка
   */
  async me(req: Request, res: Response) {
    const user = req.user!;
    const lite = await isLiteMode();
    const telephony = await telephonyService.isEnabled();
    if (user.isMaster) {
      res.json({ data: { ...MASTER_USER, lite, telephony } });
      return;
    }
    const s = await prisma.serviceman.findUnique({ where: { id: user.id } });
    if (!s) throw new AppError('Пользователь не найден', 401);
    res.json({
      data: { id: s.id, name: s.name, email: s.email ?? '', role: s.role, isMaster: false, lite, telephony, impersonatedBy: user.impersonatedBy },
    });
  },
};

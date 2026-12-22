import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma/client';
import { AppError } from '../middleware/errorHandler';
import { hasRole, ROLES } from '../utils/roles';
import { parse, requiredText, money, nullableText } from '../middleware/validate';

const fields = {
  name: requiredText(200, 'Укажите название'),
  warranty: nullableText(200),
  wholesalePrice: money('Некорректная оптовая цена').nullable().optional(),
  retailPrice: money('Некорректная розничная цена').nullable().optional(),
};
const createSchema = z.object(fields);
const updateSchema = z.object(fields).partial();

/** Название уникально и у скрытых («удалённых») модулей — понятная ошибка вместо отказа базы */
async function assertNameFree(name: string, exceptId?: string) {
  const same = await prisma.equipment.findUnique({ where: { name } });
  if (!same || same.id === exceptId) return;
  throw new AppError(
    same.isActive ? 'Модуль с таким названием уже есть' : 'Модуль с таким названием был удалён — верните его кнопкой «Добавить»',
    409,
  );
}

/** Справочник оборудования (Bi-Led модули и т.п.). Логики почти нет — без отдельного сервиса */
export const equipmentController = {
  async getAll(req: Request, res: Response) {
    const equipment = await prisma.equipment.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
    // Оптовую цену видят от менеджера
    const all = hasRole(req.user, ROLES.MANAGER);
    res.json({ data: all ? equipment : equipment.map(e => ({ ...e, wholesalePrice: null })) });
  },

  async create(req: Request, res: Response) {
    const data = parse(createSchema, req.body);
    // Модуль с этим названием удаляли — возвращаем его с новыми данными (на него ссылаются прошлые сделки)
    const hidden = await prisma.equipment.findFirst({ where: { name: data.name, isActive: false } });
    if (hidden) {
      const restored = await prisma.equipment.update({
        where: { id: hidden.id },
        data: {
          warranty: data.warranty ?? null,
          wholesalePrice: data.wholesalePrice ?? null,
          retailPrice: data.retailPrice ?? null,
          isActive: true,
        },
      });
      res.status(201).json({ data: restored });
      return;
    }
    await assertNameFree(data.name);
    res.status(201).json({ data: await prisma.equipment.create({ data }) });
  },

  async update(req: Request, res: Response) {
    const data = parse(updateSchema, req.body);
    if (data.name !== undefined) await assertNameFree(data.name, String(req.params.id));
    res.json({ data: await prisma.equipment.update({ where: { id: String(req.params.id) }, data }) });
  },

  // Оборудование есть в закрытых сделках — не удаляем, а скрываем
  async delete(req: Request, res: Response) {
    await prisma.equipment.update({ where: { id: String(req.params.id) }, data: { isActive: false } });
    res.json({ success: true });
  },
};

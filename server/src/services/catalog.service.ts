import { prisma } from '../prisma/client';
import { AppError } from '../middleware/errorHandler';
import type { ItemSide } from '../utils/itemSide';
import { hiddenCategoryName } from './hiddenCategory.logic';

/** Название занято удалённой (скрытой) категорией — освобождаем его */
async function releaseHiddenName(name: string) {
  const hidden = await prisma.category.findFirst({ where: { name, isActive: false } });
  if (hidden) await prisma.category.update({ where: { id: hidden.id }, data: { name: hiddenCategoryName(hidden) } });
}

/** Категории и услуги прайса */
export const catalogService = {
  /** Категории с активными услугами и популярностью каждой услуги */
  async listCategories() {
    const [categories, usage] = await Promise.all([
      prisma.category.findMany({
        where: { isActive: true },
        include: { services: { where: { isActive: true }, orderBy: { name: 'asc' } } },
        orderBy: { name: 'asc' },
      }),
      // Популярность услуги — сколько раз её добавляли в неотменённые записи
      prisma.recordItem.groupBy({
        by: ['serviceId'],
        where: { record: { status: { not: 'CANCELLED' }, importKey: null } },
        _count: { _all: true },
      }),
    ]);
    const usageById = new Map(usage.map(u => [u.serviceId, u._count._all]));
    return categories.map(c => ({
      ...c,
      services: c.services.map(s => ({ ...s, usageCount: usageById.get(s.id) ?? 0 })),
    }));
  },

  async createCategory(data: { name: string; color?: string | null }) {
    await releaseHiddenName(data.name);
    return prisma.category.create({ data: { name: data.name, color: data.color ?? null } });
  },

  async updateCategory(id: string, data: { name?: string; color?: string | null; customPercent?: number | null }) {
    if (data.name !== undefined) await releaseHiddenName(data.name);
    return prisma.category.update({ where: { id }, data });
  },

  /**
   * Удалённые услуги только скрыты (на них ссылаются записи), поэтому категория с ними тоже скрывается,
   * а не удаляется: её процент нужен расчёту ЗП за прошлые записи
   */
  async deleteCategory(id: string) {
    const active = await prisma.service.count({ where: { categoryId: id, isActive: true } });
    if (active > 0) throw new AppError('В категории есть услуги — сначала удалите их или перенесите в другую', 400);
    const hidden = await prisma.service.count({ where: { categoryId: id } });
    if (hidden === 0) return prisma.category.delete({ where: { id } });
    return prisma.$transaction(async tx => {
      // Как при удалении: шаблон документа остаётся, но уже без категории
      await tx.documentTemplate.updateMany({ where: { categoryId: id }, data: { categoryId: null } });
      return tx.category.update({ where: { id }, data: { isActive: false } });
    });
  },

  createService(data: {
    name: string; categoryId: string; standardPrice: number; estimatedTime: number;
    hasEquipment?: boolean; isProduct?: boolean; bySides?: boolean; defaultSide?: ItemSide; customPercent?: number | null; repairTypeId?: string | null;
  }) {
    return prisma.service.create({ data, include: { category: true } });
  },

  updateService(id: string, data: Partial<{
    name: string; categoryId: string; standardPrice: number; estimatedTime: number;
    hasEquipment: boolean; isProduct: boolean; bySides: boolean; defaultSide: ItemSide; customPercent: number | null; repairTypeId: string | null;
  }>) {
    return prisma.service.update({ where: { id }, data, include: { category: true } });
  },

  /** Услуга не удаляется (на неё ссылаются записи), а скрывается из прайса */
  deactivateService(id: string) {
    return prisma.service.update({ where: { id }, data: { isActive: false } });
  },
};

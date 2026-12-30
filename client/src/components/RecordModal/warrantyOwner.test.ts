import { describe, expect, it } from 'vitest';
import type { Record as CrmRecord } from '@/types';
import { emptyFormData, type SelectedService } from './types';
import { isWarrantyVisit, lastCarServiceman, withWarrantyOwner } from './warrantyOwner';

const item = (over: object = {}, service: object = {}) => ({ servicemanName: null, service, ...over });
const visit = (over: object) => ({ carId: 'c1', status: 'CLOSED', scheduledAt: '2026-05-01T10:00:00Z', serviceman: null, items: [], ...over }) as unknown as CrmRecord;
const row = (over: Partial<SelectedService> = {}): SelectedService =>
  ({ key: 'k', serviceId: 's', serviceName: 'Гарантия', categoryName: '', price: 0, quantity: 1, estimatedTime: 0, isWarranty: true, ...over });
const form = (serviceman: string, ...services: SelectedService[]) => ({ ...emptyFormData, serviceman, services });
const ivan = { name: 'Иван', available: true };

describe('isWarrantyVisit', () => {
  it('гарантийная услуга или источник «Гарантия»', () => {
    expect(isWarrantyVisit([row()])).toBe(true);
    expect(isWarrantyVisit([row({ isWarranty: false })], 'По гарантии')).toBe(true);
    expect(isWarrantyVisit([row({ isWarranty: false })], 'Instagram')).toBe(false);
  });
});

describe('lastCarServiceman', () => {
  it('последняя завершённая запись именно этой машины', () => {
    expect(lastCarServiceman([
      visit({ serviceman: 'Старый', scheduledAt: '2025-01-01T10:00:00Z' }),
      visit({ serviceman: 'Иван' }),
      visit({ serviceman: 'Другая машина', carId: 'c2', scheduledAt: '2026-06-01T10:00:00Z' }),
      visit({ serviceman: 'Отменена', status: 'CANCELLED', scheduledAt: '2026-06-01T10:00:00Z' }),
      visit({ serviceman: 'Активна', status: 'ACTIVE', scheduledAt: '2026-06-01T10:00:00Z' }),
    ], 'c1')).toBe('Иван');
    expect(lastCarServiceman([], 'c1')).toBeNull();
  });

  it('основного нет — исполнитель услуги; товар не считается', () => {
    expect(lastCarServiceman([visit({ items: [
      item({ servicemanName: 'Продавец' }, { isProduct: true }), item({ servicemanSplit: [{ name: 'Пётр', amount: 1 }] }),
    ] })], 'c1')).toBe('Пётр');
  });

  it('прошлый визит — гарантия, сделанная другим: тот, чья она', () => {
    expect(lastCarServiceman([visit({ serviceman: 'Олег', items: [item({ warrantyServiceman: 'Иван' }, { isWarranty: true })] })], 'c1')).toBe('Иван');
  });
});

describe('withWarrantyOwner', () => {
  it('подставляет сотрудника и «Чья гарантия»', () => {
    const next = withWarrantyOwner(form('', row()), null, ivan);
    expect(next.serviceman).toBe('Иван');
    expect(next.services[0].warrantyServiceman).toBe('Иван');
  });

  it('выбранное вручную не меняет', () => {
    const next = withWarrantyOwner(form('Олег', row({ warrantyServiceman: 'Пётр' }), row({ warrantyServiceman: null })), null, ivan);
    expect(next.serviceman).toBe('Олег');
    expect(next.services.map(s => s.warrantyServiceman)).toEqual(['Пётр', null]);
  });

  it('уволенный — только в «Чья гарантия»', () => {
    const next = withWarrantyOwner(form('', row()), null, { ...ivan, available: false });
    expect(next.serviceman).toBe('');
    expect(next.services[0].warrantyServiceman).toBe('Иван');
  });

  it('другая машина — подставленное заменяется, без истории — убирается', () => {
    const filled = withWarrantyOwner(form('', row()), null, ivan);
    expect(withWarrantyOwner(filled, 'Иван', { name: 'Пётр', available: true }).serviceman).toBe('Пётр');
    const cleared = withWarrantyOwner(filled, 'Иван', null);
    expect(cleared.serviceman).toBe('');
    expect(cleared.services[0].warrantyServiceman).toBeUndefined();
  });
});

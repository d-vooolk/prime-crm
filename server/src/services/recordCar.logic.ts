import { Prisma } from '@prisma/client';
import { normalizePlate } from '../utils/plate';

/**
 * Машина из старой программы, которой не нашлось в справочнике (bootstrap/legacyVisitsImport.ts, freeTextCar):
 * марка и модель — свободный текст, id вида legacy-*. У неё нет поколения и фото, поэтому новую запись
 * на неё не оформляем — сначала заводят авто в справочнике.
 */
export function isLegacyCar(car: { brandId: string; modelId?: string }) {
  return car.brandId.startsWith('legacy-') || (car.modelId?.startsWith('legacy-') ?? false);
}

export const LEGACY_CAR_ERROR = 'Этого автомобиля нет в справочнике — заведите его в Настройках → «Справочник авто» и выберите заново';

/**
 * Что обновить у уже существующей машины клиента. Пустые номер и пробег не затирают
 * сохранённые (кроме правки той же машины — там пустое поле очищает значение).
 * Выбранное поколение записывается всегда: иначе машина, заведённая без поколения
 * (импорт, старые записи), так и останется без него и без фото.
 */
export function existingCarUpdate(
  car: { generation?: string; generationId?: string; generationName?: string; plateNumber?: string; mileage?: string },
  opts: { clearEmpty?: boolean } = {},
): Prisma.CarUpdateInput {
  const data: Prisma.CarUpdateInput = {};
  if (opts.clearEmpty) {
    if (car.plateNumber !== undefined) data.plateNumber = car.plateNumber || null;
    if (car.mileage !== undefined) data.mileage = car.mileage || null;
  } else {
    if (car.plateNumber) data.plateNumber = car.plateNumber;
    if (car.mileage) data.mileage = car.mileage;
  }
  if (car.generationId != null && car.generationId !== '') {
    data.generationId = String(car.generationId);
    data.generation = car.generation ?? null;
    data.generationName = car.generationName ?? null;
  }
  return data;
}

/**
 * Какую из машин клиента той же марки, модели и года взять для записи; null — завести новую.
 * Одинаковых машин у клиента (юрлица) может быть несколько, их различает гос. номер:
 * другой номер — другая машина, иначе он переписал бы номер первой и в её старых записях.
 */
export function pickClientCar<T extends { id: string; plateNumber: string | null }>(
  cars: T[],
  wanted: { id?: string; plateNumber?: string },
): T | null {
  const chosen = cars.find(c => c.id === wanted.id);
  const withoutPlate = cars.find(c => !normalizePlate(c.plateNumber ?? ''));
  const plate = normalizePlate(wanted.plateNumber ?? '');
  if (!plate) return chosen ?? withoutPlate ?? cars[0] ?? null;
  const same = cars.find(c => normalizePlate(c.plateNumber ?? '') === plate);
  if (same) return same;
  return chosen && !normalizePlate(chosen.plateNumber ?? '') ? chosen : withoutPlate ?? null;
}

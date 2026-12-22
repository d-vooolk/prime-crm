import { describe, it, expect } from 'vitest';
import { existingCarUpdate, isLegacyCar, pickClientCar } from './recordCar.logic';

describe('existingCarUpdate', () => {
  it('записывает выбранное поколение машине, у которой его не было', () => {
    expect(existingCarUpdate({ generationId: '123', generation: 'V', generationName: 'V' })).toEqual({
      generationId: '123', generation: 'V', generationName: 'V',
    });
  });

  it('без выбранного поколения сохранённое не трогает', () => {
    expect(existingCarUpdate({ generationId: undefined })).toEqual({});
    expect(existingCarUpdate({ generationId: '' })).toEqual({});
  });

  it('пустые номер и пробег не затирают сохранённые', () => {
    expect(existingCarUpdate({ plateNumber: '', mileage: '' })).toEqual({});
    expect(existingCarUpdate({ plateNumber: '1234 AB-7' })).toEqual({ plateNumber: '1234 AB-7' });
  });

  it('при правке той же машины пустое поле очищает значение', () => {
    expect(existingCarUpdate({ plateNumber: '', mileage: '100' }, { clearEmpty: true }))
      .toEqual({ plateNumber: null, mileage: '100' });
  });
});

describe('isLegacyCar', () => {
  it('машина из старой программы вне справочника', () => {
    expect(isLegacyCar({ brandId: 'legacy-daf', modelId: 'legacy-daf-105' })).toBe(true);
  });

  it('машина из справочника', () => {
    expect(isLegacyCar({ brandId: 'DAF', modelId: 'XF' })).toBe(false);
  });
});

describe('pickClientCar', () => {
  const a = { id: 'a', plateNumber: '1111 AA-7' };
  const b = { id: 'b', plateNumber: '2222 BB-7' };
  const empty = { id: 'c', plateNumber: null };

  it('по номеру, кириллица и пробелы не важны', () => {
    expect(pickClientCar([a, b], { plateNumber: '2222вв7' })).toBe(b);
  });
  it('другой номер — новая машина, даже если выбрана существующая', () => {
    expect(pickClientCar([a], { id: 'a', plateNumber: '3333 AA-7' })).toBeNull();
  });
  it('номер вписывается машине, у которой его не было', () => {
    expect(pickClientCar([a, empty], { plateNumber: '3333 AA-7' })).toBe(empty);
  });
  it('без номера — выбранная, иначе без номера, иначе первая', () => {
    expect(pickClientCar([a, b], { id: 'b' })).toBe(b);
    expect(pickClientCar([a, empty], {})).toBe(empty);
    expect(pickClientCar([a, b], {})).toBe(a);
    expect(pickClientCar([], {})).toBeNull();
  });
});

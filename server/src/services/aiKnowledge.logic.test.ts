import { describe, expect, it } from 'vitest';
import { appendKnowledge, glassClientPrice, glassSide, isGlassRow, parseGlassTable, searchGlass } from './aiKnowledge.logic';

describe('isGlassRow', () => {
  it('световоды и крышки — не стёкла', () => {
    expect(isGlassRow('AUDI-A4-B6-(2000-2004)-L')).toBe(true);
    expect(isGlassRow('СВЕТОВОД-BMW-5-G30-дорест-(наруж.)-L')).toBe(false);
    expect(isGlassRow('КРЫШКА ФАРЫ AUDI A6 C6 ЛЕВАЯ')).toBe(false);
  });
});

describe('parseGlassTable', () => {
  it('разбирает строки из Excel и пропускает заголовки и пустые', () => {
    const text = 'Название\tОстаток\tЦена\nAUDI-A4-B6-(2000-2004)-L\t2\t33\n\nBMW-5-E60-БЕЗ-РЕСНИЦЫ-(2003-2010)-L \t0\t42,5\nбез цены\t1\t\n';
    expect(parseGlassTable(text)).toEqual([
      { name: 'AUDI-A4-B6-(2000-2004)-L', stock: 2, priceUsd: 33 },
      { name: 'BMW-5-E60-БЕЗ-РЕСНИЦЫ-(2003-2010)-L', stock: 0, priceUsd: 42.5 },
    ]);
  });
});

describe('glassClientPrice', () => {
  it('добавляет наценку и пересчитывает в рубли целыми', () => {
    expect(glassClientPrice(30, 20, 2.95)).toBe(148);
  });
});

describe('glassSide', () => {
  it('понимает L/R и ЛЕВАЯ/ПРАВАЯ', () => {
    expect(glassSide('AUDI-A4-B6-(2000-2004)-L')).toBe('L');
    expect(glassSide('СВЕТОВОД-BMW-5-G30-рест-(внутр.)- R')).toBe('R');
    expect(glassSide('КРЫШКА ФАРЫ AUDI A6 C6 ЛЕВАЯ')).toBe('L');
    expect(glassSide('что-то')).toBeNull();
  });
});

describe('searchGlass', () => {
  const rows = [
    { name: 'AUDI-A4-B6-(2000-2004)-L' },
    { name: 'AUDI-A4-B7-(2004-2008)-L' },
    { name: 'BMW-5-E60-БЕЗ-РЕСНИЦЫ-(2003-2010)-L' },
    { name: 'СВЕТОВОД-BMW-5-G30-дорест-(наруж.)-L' },
  ];
  it('находит по маркe и кузову', () => {
    expect(searchGlass(rows, 'стекло фары Audi A4 B6').map(r => r.name)).toEqual(['AUDI-A4-B6-(2000-2004)-L']);
    expect(searchGlass(rows, 'BMW E60').map(r => r.name)).toEqual(['BMW-5-E60-БЕЗ-РЕСНИЦЫ-(2003-2010)-L']);
    expect(searchGlass(rows, 'световод g30')).toHaveLength(1);
  });
  it('одно совпавшее слово из нескольких — не результат', () => {
    expect(searchGlass(rows, 'Audi Q7')).toEqual([]);
  });
});

describe('appendKnowledge', () => {
  it('дописывает абзацем', () => {
    expect(appendKnowledge('Правило 1\n', ' Правило 2 ')).toBe('Правило 1\n\nПравило 2');
    expect(appendKnowledge('', 'Правило')).toBe('Правило');
  });
});

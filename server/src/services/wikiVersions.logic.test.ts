import { describe, expect, it } from 'vitest';
import { contentConflict, isStaleVersion } from './wikiVersions.logic';

describe('contentConflict', () => {
  it('раздел не меняли — сохраняем', () => {
    expect(contentConflict('старый', 'новый', 'старый')).toBe(false);
  });

  it('раздел изменил кто-то другой — конфликт', () => {
    expect(contentConflict('чужой', 'новый', 'старый')).toBe(true);
  });

  it('другой уже сохранил тот же текст — не конфликт', () => {
    expect(contentConflict('новый', 'новый', 'старый')).toBe(false);
  });

  it('переносы строк Windows не считаются отличием', () => {
    expect(contentConflict('а\nб', 'в', 'а\r\nб')).toBe(false);
  });

  it('старый клиент без исходного текста — как раньше', () => {
    expect(contentConflict('чужой', 'новый', undefined)).toBe(false);
  });
});

describe('isStaleVersion', () => {
  const at = new Date('2026-12-22T10:00:00.123Z');

  it('та же версия', () => {
    expect(isStaleVersion(at, '2026-12-22T10:00:00.123Z')).toBe(false);
  });

  it('правку изменили', () => {
    expect(isStaleVersion(at, '2026-12-22T09:59:00.000Z')).toBe(true);
  });

  it('без версии не проверяется', () => {
    expect(isStaleVersion(at, undefined)).toBe(false);
  });
});

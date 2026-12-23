import { describe, expect, it } from 'vitest';
import { isMarked, popAction, withMark, withoutMark } from './backClose.logic';

const page = { idx: 2, key: 'b' };
const base = { ownBack: false, overlayOpen: false, pageDirty: false };

describe('popAction', () => {
  it('открыто окно — «Назад» закрывает его, а не уводит со страницы', () => {
    expect(popAction({ ...base, from: withMark(page), to: page, overlayOpen: true })).toBe('close');
  });
  it('окно уже закрыли крестиком — страница не меняется', () => {
    expect(popAction({ ...base, from: withMark(page), to: page })).toBe('settle');
    expect(popAction({ ...base, from: withMark(page), to: page, ownBack: true })).toBe('settle');
  });
  it('окон нет — обычный переход', () => {
    expect(popAction({ ...base, from: page, to: { idx: 1 } })).toBe('route');
    expect(popAction({ ...base, from: page, to: null })).toBe('route');
  });
  it('«Вперёд» на запись закрытого окна — вернуться', () => {
    expect(popAction({ ...base, from: page, to: withMark(page) })).toBe('bounce');
  });
  it('несохранённый ввод: спрашиваем только при уходе назад', () => {
    expect(popAction({ ...base, from: page, to: { idx: 1 }, pageDirty: true })).toBe('ask');
    expect(popAction({ ...base, from: page, to: { idx: 3 }, pageDirty: true })).toBe('route');
  });
  it('сразу на несколько страниц назад — обычный переход', () => {
    expect(popAction({ ...base, from: withMark(page), to: { idx: 0 }, overlayOpen: true })).toBe('route');
  });
});

it('пометка не теряет состояние роутера', () => {
  expect(isMarked(withMark(page))).toBe(true);
  expect(withoutMark(withMark(page))).toEqual(page);
  expect(withoutMark(null)).toBeNull();
});

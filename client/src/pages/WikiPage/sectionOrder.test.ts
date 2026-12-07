import { describe, expect, it } from 'vitest';
import { orderSections } from './sectionOrder';

describe('orderSections', () => {
  const filled = new Set(['dho', 'lenses']);
  const isFilled = (id: string) => filled.has(id);

  it('заполненные — первыми, даже перед пустым «Общим», порядок внутри групп сохраняется', () => {
    expect(orderSections(['general', 'glass', 'dho', 'lenses'], isFilled)).toEqual(['dho', 'lenses', 'general', 'glass']);
  });

  it('ничего не заполнено — порядок прежний', () => {
    expect(orderSections(['general', 'glass'], () => false)).toEqual(['general', 'glass']);
  });
});

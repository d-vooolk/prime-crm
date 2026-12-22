import { describe, expect, it } from 'vitest';
import { leadFormData, telHref, toCrmPhone } from './leads.utils';

describe('toCrmPhone', () => {
  it('оставляет номер в маске сайта как есть', () => {
    expect(toCrmPhone('+375 (29) 123-45-67')).toBe('+375 (29) 123-45-67');
  });

  it('приводит номер без маски к формату записи', () => {
    expect(toCrmPhone('+375291234567')).toBe('+375 (29) 123-45-67');
    expect(toCrmPhone('80291234567')).toBe('+375 (29) 123-45-67');
    expect(toCrmPhone('29 123 45 67')).toBe('+375 (29) 123-45-67');
  });

  it('чужой или неполный номер не трогает', () => {
    expect(toCrmPhone(' +7 916 123-45-67 ')).toBe('+7 916 123-45-67');
    expect(toCrmPhone('12345')).toBe('12345');
  });
});

describe('telHref', () => {
  it('оставляет только цифры и плюс', () => {
    expect(telHref('+375 (29) 123-45-67')).toBe('tel:+375291234567');
  });
});

describe('leadFormData', () => {
  it('текст заявки — в примечание, источник — из справочника', () => {
    expect(leadFormData({ message: 'Потеют фары', page: '/fary', source: null, clientSourceId: 'src_site' }))
      .toEqual({ clientNotes: 'Заявка с сайта: Потеют фары\nСтраница: /fary', clientSourceId: 'src_site' });
  });
  it('пустая заявка ничего не подставляет', () => {
    expect(leadFormData({ message: null, page: null, source: null, clientSourceId: null })).toEqual({ clientNotes: '' });
  });
});

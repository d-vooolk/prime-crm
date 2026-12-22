import { afterEach, describe, expect, it, vi } from 'vitest';
import { kopecksInWords, numberToRussianWords } from './numberToWords';
import { docAmount, escapeFields, escapeHtml, multiline, openPrintWindow } from './shared';
import { onPrintBlocked } from './blocked';
import { buildCompletionActHtml } from './completionAct';
import { buildWorkOrderHtml } from './workOrder';
import { buildInvoiceHtml } from './invoice';
import { buildLegalActHtml } from './legalAct';
import { fillWarrantyTerm, NO_WARRANTY } from './warranty';
import { buildMemoHtml } from './actMemoLayout';
import { buildServiceContractHtml, contractWarrantyClauses } from './serviceContract';
import { CompanySettings, Record } from '@/types';

describe('numberToRussianWords', () => {
  it('ноль и простые числа', () => {
    expect(numberToRussianWords(0)).toBe('ноль');
    expect(numberToRussianWords(7)).toBe('семь');
    expect(numberToRussianWords(15)).toBe('пятнадцать');
    expect(numberToRussianWords(120)).toBe('сто двадцать');
  });

  it('тысячи — женского рода и с правильной формой', () => {
    expect(numberToRussianWords(1000)).toBe('одна тысяча');
    expect(numberToRussianWords(2000)).toBe('две тысячи');
    expect(numberToRussianWords(5000)).toBe('пять тысяч');
    expect(numberToRussianWords(11000)).toBe('одиннадцать тысяч');
    expect(numberToRussianWords(21345)).toBe('двадцать одна тысяча триста сорок пять');
  });

  it('дробная часть отбрасывается', () => {
    expect(numberToRussianWords(99.99)).toBe('девяносто девять');
  });
});

describe('escapeHtml / multiline', () => {
  it('экранирует спецсимволы', () => {
    expect(escapeHtml('<b>"A" & B</b>')).toBe('&lt;b&gt;&quot;A&quot; &amp; B&lt;/b&gt;');
  });

  it('сохраняет переносы и обрезает края', () => {
    expect(multiline('  строка 1\nстрока <2>  ')).toBe('строка 1<br>строка &lt;2&gt;');
  });
});

describe('fillWarrantyTerm', () => {
  const text = 'Гарантия на шов - в течение ____ с даты акта';

  it('без выбранного срока оставляет прочерк', () => {
    expect(fillWarrantyTerm(text)).toBe(text);
  });

  it('подставляет срок в родительном падеже', () => {
    expect(fillWarrantyTerm(text, '1 месяц')).toBe('Гарантия на шов - в течение 1 месяца с даты акта');
    expect(fillWarrantyTerm(text, '1 год')).toBe('Гарантия на шов - в течение 1 года с даты акта');
  });

  it('незнакомый срок подставляет как есть', () => {
    expect(fillWarrantyTerm(text, '3 недели')).toBe('Гарантия на шов - в течение 3 недели с даты акта');
  });

  it('«Без гарантии» убирает «в течение»', () => {
    expect(fillWarrantyTerm(text, NO_WARRANTY)).toBe('Гарантия на шов - гарантия не предоставляется с даты акта');
  });

  it('прочерк без «в течение» тоже заменяется', () => {
    expect(fillWarrantyTerm('Срок: ____', '6 месяцев')).toBe('Срок: 6 месяцев');
  });
});

describe('buildMemoHtml', () => {
  it('заголовки, списки, абзацы и пустые строки', () => {
    const html = buildMemoHtml('Фары:\n- пункт 1\n- пункт <2>\n\nТекст');
    expect(html).toBe(
      '<div class="memo-title">Фары:</div><ul><li>пункт 1</li><li>пункт &lt;2&gt;</li></ul>'
      + '<div class="memo-gap"></div><p>Текст</p>',
    );
  });

  it('закрывает список в конце', () => {
    expect(buildMemoHtml('- один')).toBe('<ul><li>один</li></ul>');
  });
});

describe('contractWarrantyClauses', () => {
  const module = (id: string, name: string, warranty?: string) => ({ id, name, warranty });
  const base = { items: [] as Record['items'], deal: undefined, legalWarranty: undefined as string | undefined };

  it('срок на работу не указан — прочерк', () => {
    expect(contractWarrantyClauses(base)).toEqual([
      'Гарантийный срок на оказанные Услуги составляет ____ с даты подписания акта приема-сдачи Услуг.',
    ]);
  });

  it('срок на работу и модули из позиций записи без повторов', () => {
    const items = [
      { equipment: module('e1', 'Bi-LED X', '2 года') },
      { equipment: module('e1', 'Bi-LED X', '2 года') },
      { equipment: module('e2', 'Линза Y') },
      { equipment: null },
    ] as unknown as Record['items'];
    expect(contractWarrantyClauses({ ...base, items, legalWarranty: '6 месяцев' })).toEqual([
      'Гарантийный срок на оказанные Услуги составляет 6 месяцев и исчисляется с даты подписания акта приема-сдачи Услуг.',
      'На установленные модули «Bi-LED X» действует гарантия производителя — 2 года.',
      'На установленные модули «Линза Y» действует гарантия производителя на его условиях.',
    ]);
  });

  it('без гарантии; у закрытой сделки — её оборудование и срок, если у записи нет своего', () => {
    expect(contractWarrantyClauses({ ...base, legalWarranty: NO_WARRANTY })[0])
      .toBe('Гарантия на оказанные Услуги не предоставляется.');
    const deal = { warranty: '1 год', equipment: [{ equipment: module('e3', 'Z', '1 год') }] } as unknown as Record['deal'];
    expect(contractWarrantyClauses({ ...base, deal })).toEqual([
      'Гарантийный срок на оказанные Услуги составляет 1 год и исчисляется с даты подписания акта приема-сдачи Услуг.',
      'На установленные модули «Z» действует гарантия производителя — 1 год.',
    ]);
  });
});

describe('суммы в документах', () => {
  it('целые — без копеек, дробные — точно', () => {
    expect(docAmount(1250).replace(/\s/g, ' ')).toBe('1 250');
    expect(docAmount(1250.5).replace(/\s/g, ' ')).toBe('1 250,50');
    expect(docAmount(0.1 + 0.2)).toBe('0,30');
    expect(docAmount(199.99999999999997)).toBe('200');
  });

  it('копейки прописью', () => {
    expect(kopecksInWords(1250)).toBe('');
    expect(kopecksInWords(1250.5)).toBe(' пятьдесят копеек');
    expect(kopecksInWords(10.01)).toBe(' одна копейка');
    expect(kopecksInWords(10.22)).toBe(' двадцать две копейки');
    expect(kopecksInWords(10.12)).toBe(' двенадцать копеек');
    expect(numberToRussianWords(199.99999999999997)).toBe('двести');
  });
});

describe('экранирование во всех документах', () => {
  const evil = '<img src=x onerror=alert(1)>';
  // Каждое текстовое поле записи и реквизитов — с разметкой
  const record = {
    id: 'record-12345678', documentNumber: `N${evil}`, scheduledAt: '2026-12-22T10:00:00.000Z', isLegalEntity: true,
    receptionist: evil, serviceman: evil, defects: evil, legalWarranty: evil,
    client: { id: 'c', name: evil, phone: evil },
    car: { id: 'a', brand: evil, model: evil, year: evil, plateNumber: evil, mileage: evil },
    items: [{
      id: 'i', price: 99.5, quantity: 1, prepaidAmount: 10, equipment: { id: 'e', name: evil, warranty: evil },
      service: { id: 's', name: evil, category: { id: 'k', name: evil } },
    }],
    deal: {
      finalPrice: 1250.5, closedAt: '2026-12-22T10:00:00.000Z', warranty: evil, recommendations: evil,
      equipment: [{ equipment: { id: 'e', name: evil, warranty: evil } }],
    },
    legalCompanyName: evil, legalAddress: evil, legalActualAddress: evil, legalUnp: evil, legalOkpo: evil, legalPhone: evil,
    legalBankDetails: `${evil}\n${evil}`, legalVin: evil, legalBasis: evil, legalRepresentative: evil, legalRepresentativeGenitive: evil,
    legalRepresentativePosition: evil, legalRepresentativePositionGenitive: evil, executorSignatoryName: evil,
    executorSignatoryNameGenitive: evil, executorSignatoryPositionGenitive: evil, executorSignatoryBasis: evil,
  } as unknown as Record;
  const settings = {
    name: evil, taxId: evil, legalAddress: evil, actualAddress: evil, postalAddress: evil, phone: evil, bankDetails: evil, bic: evil,
    directorName: evil,
  } as unknown as CompanySettings;

  const documents: Array<[string, string]> = [
    ['акт', buildCompletionActHtml(record, settings, '22.12.2026', evil, evil, `Текст ${evil} ____`)],
    ['заявка', buildWorkOrderHtml(record, settings, evil)],
    ['счёт', buildInvoiceHtml(record, settings)],
    ['акт юрлица', buildLegalActHtml(record, settings)],
    ['договор', buildServiceContractHtml(record, settings)],
  ];

  it.each(documents)('%s: разметка из данных остаётся текстом и экранирована один раз', (_name, html) => {
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('&amp;lt;');
  });

  it('суммы с копейками — цифрами и прописью', () => {
    const invoice = buildInvoiceHtml(record, settings).replace(/\u00a0/g, ' ');
    expect(invoice).toContain('1 250,50 бел. руб. (одна тысяча двести пятьдесят) белорусских рублей пятьдесят копеек');
    expect(buildServiceContractHtml(record, settings)).toContain('(одна тысяча двести пятьдесят белорусских рублей пятьдесят копеек)');
  });

  it('числа и пустые значения escapeFields не трогает', () => {
    expect(escapeFields({ a: 1, b: null, c: undefined, d: ['<'], e: true })).toEqual({ a: 1, b: null, c: undefined, d: ['&lt;'], e: true });
  });
});

describe('окно печати заблокировано', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('передаёт повтор печати приложению, без него — ошибка', () => {
    const open = vi.fn(() => null);
    vi.stubGlobal('window', { open });
    expect(() => openPrintWindow('<p></p>')).toThrow('заблокировал');

    let retry: (() => void) | undefined;
    const off = onPrintBlocked(r => { retry = r; });
    openPrintWindow('<p></p>');
    retry?.();
    expect(open).toHaveBeenCalledTimes(3);
    off();
  });
});

import { describe, it, expect } from 'vitest';
import {
  clip as clipText, replyToAddress, stripNul,
  makePreview, safeContentType, isViewableType, clip, pickNewUids,
  parseRecipients, isEmailAddress, replySubject, replyReferences, textToHtml,
  matchMailRule, applyMailRules, type MailRuleMatch,
} from '../utils/mail';
import { isMailAttachmentPath } from '../utils/uploads';

describe('почта — превью письма', () => {
  it('склеивает строки и убирает цитаты', () => {
    expect(makePreview('Здравствуйте!\n\n> старое письмо\nЗапишите на   пятницу')).toBe('Здравствуйте! Запишите на пятницу');
  });

  it('обрезает длинный текст', () => {
    const preview = makePreview('а'.repeat(500), 20)!;
    expect(preview).toHaveLength(20);
    expect(preview.endsWith('…')).toBe(true);
  });

  it('пустой текст — null', () => {
    expect(makePreview('')).toBeNull();
    expect(makePreview('> только цитата')).toBeNull();
    expect(makePreview(undefined)).toBeNull();
  });
});

describe('почта — типы вложений', () => {
  it('картинки и PDF можно открыть, остальное — только скачать', () => {
    expect(safeContentType('image/png')).toBe('image/png');
    expect(safeContentType('application/pdf; name="a.pdf"')).toBe('application/pdf');
    expect(safeContentType('text/html')).toBe('application/octet-stream');
    expect(safeContentType('image/svg+xml')).toBe('application/octet-stream');
    expect(safeContentType(undefined)).toBe('application/octet-stream');
    expect(isViewableType('IMAGE/JPEG')).toBe(true);
    expect(isViewableType('application/zip')).toBe(false);
  });

  it('clip обрезает и чистит пустое', () => {
    expect(clip('  abc  ', 2)).toBe('ab');
    expect(clip('   ', 10)).toBeNull();
    expect(clip(null, 10)).toBeNull();
  });
});

describe('почта — какие письма забирать', () => {
  it('отбрасывает уже забранные и сортирует', () => {
    expect(pickNewUids([12, 10, 11, 9], 10, 100)).toEqual([11, 12]);
  });

  it('«N:*» вернул только старое последнее письмо — забирать нечего', () => {
    expect(pickNewUids([10], 10, 100)).toEqual([]);
  });

  it('при переполнении берёт самые свежие', () => {
    expect(pickNewUids([1, 2, 3, 4, 5], 0, 2)).toEqual([4, 5]);
  });
});

describe('вложения писем не раздаются статикой', () => {
  it('ловит обходы через кодирование и пути', () => {
    expect(isMailAttachmentPath('/mail/a.bin')).toBe(true);
    expect(isMailAttachmentPath('/%6Dail/a.bin')).toBe(true);
    expect(isMailAttachmentPath('//mail/a.bin')).toBe(true);
    expect(isMailAttachmentPath('/wiki/../mail/a.bin')).toBe(true);
    expect(isMailAttachmentPath('/MAIL/a.bin')).toBe(true);
    expect(isMailAttachmentPath('/mail%2Fa.bin')).toBe(true);
    expect(isMailAttachmentPath('/%E0%A4%A')).toBe(true);
  });

  it('остальные загрузки отдаются', () => {
    expect(isMailAttachmentPath('/wiki/photo.jpg')).toBe(false);
    expect(isMailAttachmentPath('/repair-types/rt-1.webp')).toBe(false);
    expect(isMailAttachmentPath('/mailbox.jpg')).toBe(false);
  });
});

describe('parseRecipients', () => {
  it('адреса из строки с именами, разделителями и повторами', () => {
    expect(parseRecipients('a@b.by, Иван <c@d.by>; A@B.by\n e@f.by')).toEqual(['a@b.by', 'c@d.by', 'e@f.by']);
    expect(parseRecipients('')).toEqual([]);
    expect(parseRecipients(null)).toEqual([]);
  });
});

describe('isEmailAddress', () => {
  it('проверяет формат адреса', () => {
    expect(isEmailAddress('info@prime-auto.by')).toBe(true);
    expect(isEmailAddress('info@prime-auto')).toBe(false);
    expect(isEmailAddress('Иван <a@b.by>')).toBe(false);
  });
});

describe('replySubject', () => {
  it('добавляет Re: один раз', () => {
    expect(replySubject('Счёт')).toBe('Re: Счёт');
    expect(replySubject('RE: Счёт')).toBe('RE: Счёт');
    expect(replySubject(null)).toBe('Re:');
  });
});

describe('replyReferences', () => {
  it('цепочка без повторов', () => {
    expect(replyReferences('<b@x>', '<a@x> <b@x>')).toBe('<a@x> <b@x>');
    expect(replyReferences('<a@x>')).toBe('<a@x>');
    expect(replyReferences(null)).toBeUndefined();
  });
});

describe('textToHtml', () => {
  it('экранирует и переносит строки', () => {
    expect(textToHtml('<b>\n&')).toContain('&lt;b&gt;<br>&amp;');
  });
});

describe('почта — правила', () => {
  const msg = { account: 'info@prime.by', fromName: 'Робот VDF', fromAddress: 'noreply@vdf.by', subject: 'Выгрузка товаров завершена успешно',
    text: 'Здравствуйте!\nОТЧЁТ О ВЫГРУЗКЕ\nТоваров: 120' };
  const rule = (r: Partial<MailRuleMatch>): MailRuleMatch => ({ account: null, fromContains: null, subjectContains: null, textContains: null, action: 'READ', ...r });

  it('отправитель — по адресу или имени, без учёта регистра', () => {
    expect(matchMailRule(rule({ fromContains: 'VDF.BY' }), msg)).toBe(true);
    expect(matchMailRule(rule({ fromContains: 'робот' }), msg)).toBe(true);
    expect(matchMailRule(rule({ fromContains: 'shop.by' }), msg)).toBe(false);
  });

  it('все заданные условия сразу', () => {
    expect(matchMailRule(rule({ fromContains: 'vdf.by', subjectContains: 'успешно' }), msg)).toBe(true);
    expect(matchMailRule(rule({ fromContains: 'vdf.by', subjectContains: 'ошибка' }), msg)).toBe(false);
  });

  it('текст письма — заголовок и строки внутри письма', () => {
    expect(matchMailRule(rule({ textContains: 'отчёт о выгрузке' }), msg)).toBe(true);
    expect(matchMailRule(rule({ textContains: 'ошибка' }), msg)).toBe(false);
    expect(matchMailRule(rule({ textContains: 'отчёт', subjectContains: 'успешно' }), msg)).toBe(true);
    expect(matchMailRule(rule({ textContains: 'отчёт' }), { ...msg, text: null })).toBe(false);
  });

  it('«ё» и «е» не различаются (отчёт по импорту Куфара пишет «отчет»)', () => {
    const kufar = { ...msg, fromAddress: 'noreply@kufar.by', subject: 'kufar.by, отчет по импорту объявлений pro info@vdf.by' };
    expect(matchMailRule(rule({ fromContains: 'noreply@kufar.by', subjectContains: 'отчёт по импорту' }), kufar)).toBe(true);
    expect(matchMailRule(rule({ subjectContains: 'Отчет  по импорту' }), kufar)).toBe(true);
  });

  it('правило другого ящика и правило без условий не подходят', () => {
    expect(matchMailRule(rule({ account: 'other@prime.by', fromContains: 'vdf' }), msg)).toBe(false);
    expect(matchMailRule(rule({ fromContains: '  ', subjectContains: '', textContains: ' ' }), msg)).toBe(false);
  });

  it('«В уведомления» сильнее «Прочитано»', () => {
    expect(applyMailRules([], msg)).toBeNull();
    expect(applyMailRules([rule({ fromContains: 'vdf' })], msg)).toEqual({ isRead: true, isNotification: false });
    expect(applyMailRules([rule({ fromContains: 'vdf' }), rule({ subjectContains: 'выгрузка', action: 'NOTIFICATIONS' })], msg))
      .toEqual({ isRead: false, isNotification: true });
  });
});

describe('нулевой байт и адрес для ответа', () => {
  it('нулевой байт вырезается — PostgreSQL его не хранит', () => {
    expect(stripNul('а\u0000б')).toBe('аб');
    expect(clipText('\u0000тема\u0000', 100)).toBe('тема');
    expect(clipText('\u0000', 100)).toBeNull();
  });

  it('Reply-To — только если отличается от отправителя', () => {
    expect(replyToAddress([], 'a@b.by')).toBeNull();
    expect(replyToAddress(['A@b.by'], 'a@b.by')).toBeNull();
    expect(replyToAddress(['client@mail.ru'], 'noreply@site.by')).toBe('client@mail.ru');
    expect(replyToAddress(['a@b.by', undefined, 'c@d.by'], null)).toBe('a@b.by, c@d.by');
  });
});

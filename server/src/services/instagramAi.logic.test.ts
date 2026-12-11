import { describe, expect, it } from 'vitest';
import {
  AI_DEBOUNCE_MS, AI_DRAFT_DEBOUNCE_MS, AI_HUMAN_TAKEOVER_MS, AI_MAX_IMAGES, aiReplyDelay, AiHistoryMessage, aiNowText, aiSkipReason, buildSystemPrompt,
  AI_MESSAGE_BREAK, aiTimeMark, AI_PAUSE, AI_PAUSE_MS, joinAiParts, splitAiParts, aiContactText, imagesToLoad, isCarYear, parseBookingTime, splitAiMessages, splitForInstagram, toClaudeMessages,
} from './instagramAi.logic';

const msg = (mid: string, fromUs: boolean, text: string | null, attachments: AiHistoryMessage['attachments'] = null): AiHistoryMessage => ({
  mid, fromUs, text, attachments,
});

describe('toClaudeMessages', () => {
  it('клиент — user, мы — assistant, подряд идущие склеиваются, наше начало отбрасывается', () => {
    const result = toClaudeMessages([
      msg('0', true, 'Здравствуйте!'),
      msg('1', false, 'Привет'),
      msg('2', false, 'Сколько стоят линзы?'),
      msg('3', true, 'Какая у вас машина?'),
    ], new Map());
    expect(result.map(m => m.role)).toEqual(['user', 'assistant']);
    expect(result[0].content).toEqual([{ type: 'text', text: 'Привет' }, { type: 'text', text: 'Сколько стоят линзы?' }]);
  });

  it('загруженное фото — картинкой, остальные вложения — пометкой', () => {
    const result = toClaudeMessages([
      msg('1', false, 'Вот фара', [{ type: 'image', url: 'u1' }, { type: 'audio', url: 'u2' }]),
    ], new Map([['1:0', { mediaType: 'image/jpeg', data: 'AAA' }]]));
    const blocks = result[0].content as { type: string }[];
    expect(blocks.map(b => b.type)).toEqual(['image', 'text', 'text']);
    expect(blocks[1]).toEqual({ type: 'text', text: '[голосовое сообщение — прослушать не могу]' });
  });
});

describe('imagesToLoad', () => {
  it('только фото клиента, последние', () => {
    const history = Array.from({ length: AI_MAX_IMAGES + 2 }, (_, i) => msg(String(i), false, null, [{ type: 'image', url: `u${i}` }]));
    history.push(msg('us', true, null, [{ type: 'image', url: 'ours' }]));
    const keys = imagesToLoad(history).map(i => i.key);
    expect(keys).toHaveLength(AI_MAX_IMAGES);
    expect(keys[0]).toBe('2:0');
    expect(keys).not.toContain('us:0');
  });
});

describe('aiSkipReason', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  const base = {
    mode: 'AUTO' as const, configured: true, paused: false, lastMessage: { fromUs: false },
    windowOpen: true, lastHumanReplyAt: null, now,
  };

  it('отвечает на сообщение клиента', () => {
    expect(aiSkipReason(base)).toBeNull();
  });

  it('молчит: выключено, пауза, уже ответили, окно закрыто', () => {
    expect(aiSkipReason({ ...base, mode: 'OFF' })).toBe('off');
    expect(aiSkipReason({ ...base, paused: true })).toBe('paused');
    expect(aiSkipReason({ ...base, lastMessage: { fromUs: true } })).toBe('answered');
    expect(aiSkipReason({ ...base, windowOpen: false })).toBe('window-closed');
  });

  it('недавно отвечал человек — автоответ молчит, черновик пишется', () => {
    const lastHumanReplyAt = new Date(now.getTime() - AI_HUMAN_TAKEOVER_MS + 60_000);
    expect(aiSkipReason({ ...base, lastHumanReplyAt })).toBe('human-active');
    expect(aiSkipReason({ ...base, mode: 'DRAFT', lastHumanReplyAt })).toBeNull();
    expect(aiSkipReason({ ...base, lastHumanReplyAt: new Date(now.getTime() - AI_HUMAN_TAKEOVER_MS - 1) })).toBeNull();
  });
});

describe('parseBookingTime', () => {
  const now = new Date(2026, 11, 9, 12, 0); // среда

  it('рабочий день и часы — дата записи', () => {
    const r = parseBookingTime('2026-12-10', '10:30', now);
    expect('at' in r && r.at.getHours()).toBe(10);
  });

  it('прошлое, выходные и нерабочие часы — ошибка', () => {
    expect(parseBookingTime('2026-12-09', '11:00', now)).toHaveProperty('error');
    expect(parseBookingTime('2026-12-12', '10:00', now)).toHaveProperty('error');
    expect(parseBookingTime('2026-12-10', '19:00', now)).toHaveProperty('error');
    expect(parseBookingTime('2026-12-10', '08:59', now)).toHaveProperty('error');
    expect(parseBookingTime('2026-02-30', '10:00', now)).toHaveProperty('error');
    expect(parseBookingTime('10.12.2026', '10:00', now)).toHaveProperty('error');
  });
});

describe('splitForInstagram', () => {
  it('короткий — одним сообщением, длинный — по абзацам и словам', () => {
    expect(splitForInstagram('Привет')).toEqual(['Привет']);
    expect(splitForInstagram('aaaa\n\nbbbb', 6)).toEqual(['aaaa', 'bbbb']);
    const parts = splitForInstagram('слово '.repeat(50), 40);
    expect(parts.every(p => p.length <= 40)).toBe(true);
    expect(parts.join(' ').split(' ').filter(Boolean)).toHaveLength(50);
  });
});

describe('buildSystemPrompt / aiNowText', () => {
  it('в инструкции — правила мастерской и справочник, время — отдельно', () => {
    const prompt = buildSystemPrompt('Гарантия 1 год', [{ id: 's1', name: 'Линзы', category: 'Ретрофит', price: 300, minutes: 240 }],
      { address: 'Минск', hours: 'Пн–Пт', phone: '+375', site: 'https://x' }, { biled: 1200, ownModules: 800 }, 'Железнодорожная, 23');
    expect(prompt).toContain('Гарантия 1 год');
    expect(prompt).toContain('Двухчиповые bi-led под ключ — 1200 р.');
    expect(prompt).toContain('работа по установке — 800 р.');
    expect(prompt).toContain('1100 р. для обычных фар');
    expect(prompt).toContain('Железнодорожная, 23');
    expect(prompt).toContain('s1 | Ретрофит | Линзы | от 300 р. | 240 мин');
    expect(aiNowText(new Date(2026, 11, 9, 14, 5))).toBe('Сейчас среда, 2026-12-09, 14:05 (Минск).');
  });
});

describe('splitAiMessages', () => {
  it('режет ответ на отдельные сообщения по разделителю', () => {
    expect(splitAiMessages(`Здравствуйте, Назар${AI_MESSAGE_BREAK}\nФары рефлекторные или линзы?`))
      .toEqual(['Здравствуйте, Назар', 'Фары рефлекторные или линзы?']);
    expect(splitAiMessages('Одно сообщение')).toEqual(['Одно сообщение']);
    expect(splitAiMessages(`${AI_MESSAGE_BREAK} ${AI_MESSAGE_BREAK}`)).toEqual([]);
  });
});

describe('aiContactText', () => {
  it('отдаёт имя и username из профиля', () => {
    expect(aiContactText({ name: 'Назар', username: 'nazar_bmw' })).toContain('«Назар», @nazar_bmw');
    expect(aiContactText({ name: null, username: 'x_drift' })).toContain('не указано, @x_drift');
    expect(aiContactText(null)).toContain('не указано');
  });
});

describe('aiReplyDelay', () => {
  it('долгая пауза — только в «Автоответе», черновик — почти сразу', () => {
    expect(aiReplyDelay('AUTO')).toBe(AI_DEBOUNCE_MS);
    expect(aiReplyDelay('DRAFT')).toBe(AI_DRAFT_DEBOUNCE_MS);
    expect(AI_DRAFT_DEBOUNCE_MS).toBeLessThan(AI_DEBOUNCE_MS);
  });
});

describe('splitAiParts', () => {
  it('пауза — только перед сообщением после <pause/>', () => {
    const parts = splitAiParts(`Цена 1200 р.${AI_MESSAGE_BREAK}Стёкла 270 р.${AI_PAUSE}Вас записать?`);
    expect(parts).toEqual([
      { text: 'Цена 1200 р.', delayMs: 0 },
      { text: 'Стёкла 270 р.', delayMs: 0 },
      { text: 'Вас записать?', delayMs: AI_PAUSE_MS },
    ]);
    expect(joinAiParts(parts)).toBe(`Цена 1200 р.${AI_MESSAGE_BREAK}Стёкла 270 р.${AI_PAUSE}Вас записать?`);
  });

  it('пауза в начале и пустые части не считаются', () => {
    expect(splitAiParts(`${AI_PAUSE} Привет ${AI_PAUSE} ${AI_MESSAGE_BREAK}`)).toEqual([{ text: 'Привет', delayMs: 0 }]);
  });
});

describe('toClaudeMessages: метки времени', () => {
  const at = (h: number) => new Date(2026, 11, 11, h, 3);
  const msg = (mid: string, fromUs: boolean, text: string, sentAt: Date) => ({ mid, fromUs, text, attachments: null, sentAt });

  it('метка у первого сообщения и после перерыва от 3 часов, только у клиента', () => {
    const out = toClaudeMessages([
      msg('1', false, 'X5 цена', at(9)),
      msg('2', true, 'Подскажите год', at(9)),
      msg('3', false, '2005', at(10)),
      msg('4', false, 'А для 2007?', at(17)),
    ], new Map());
    const texts = out.flatMap(m => (Array.isArray(m.content) ? m.content : [])).map(b => (b.type === 'text' ? b.text : ''));
    expect(texts).toEqual([aiTimeMark(at(9)), 'X5 цена', 'Подскажите год', '2005', aiTimeMark(at(17)), 'А для 2007?']);
  });
});

describe('isCarYear', () => {
  const now = new Date(2026, 11, 11);

  it('год со слов клиента — четыре цифры в разумных пределах', () => {
    expect(isCarYear('2017', now)).toBe(true);
    expect(isCarYear('2027', now)).toBe(true);
  });

  it('нет года или не год — запись не создаётся', () => {
    expect(isCarYear(undefined, now)).toBe(false);
    expect(isCarYear('', now)).toBe(false);
    expect(isCarYear('2017–2020', now)).toBe(false);
    expect(isCarYear('дорест', now)).toBe(false);
    expect(isCarYear('2030', now)).toBe(false);
  });
});

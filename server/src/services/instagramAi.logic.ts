import type Anthropic from '@anthropic-ai/sdk';
import { IG_MESSAGE_MAX } from './instagram.logic';

/**
 * Нейросеть в Instagram Direct (services/instagramAi.service.ts): инструкция, переписка в формате
 * Messages API, проверки записи. Здесь — только чистые функции.
 */

/** Модели на выбор (id OpenRouter): все понимают фото */
export const AI_MODELS = [
  { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5 — рекомендуется' },
  { id: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5 — умнее, дороже в 2 раза' },
  { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5 — самая дешёвая' },
] as const;

/** Подпись ответов, которые нейросеть отправила сама */
export const AI_AUTHOR = 'Нейросеть';

/** Ждём, пока клиент допишет: сообщения подряд — один ответ */
export const AI_DEBOUNCE_MS = 25_000;
/** Ответил человек — в режиме «Автоответ» бот в этом диалоге молчит столько */
export const AI_HUMAN_TAKEOVER_MS = 12 * 60 * 60 * 1000;
/** Сколько последних сообщений диалога видит бот */
export const AI_HISTORY_MESSAGES = 40;
/** Фото клиента, которые бот видит (последние); остальные — пометкой «[фото]» */
export const AI_MAX_IMAGES = 6;

/** Знания по умолчанию — то, что владелец рассказал при запуске; правятся в Настройках */
export const DEFAULT_AI_INSTRUCTIONS = [
  'Гарантия: на переклейку фары, если она расклеивалась, — 1 год; на остальные работы — 1 месяц.',
  'Оплата: наличные, банковская карта, карты рассрочки.',
  'Обычно все работы делаются в течение одного дня, за редким исключением.',
  'Запись заранее нужна всегда: клиент называет желаемую дату, мы смотрим по загруженности.',
  'Цены из справочника — ориентир: называй их как «от …», окончательную стоимость мастер подтверждает после осмотра.',
].join('\n');

/** Рабочие часы для записи: Пн–Пт 09:00–19:00 (BRAND.hours) */
export const WORK_DAYS = [1, 2, 3, 4, 5];
export const WORK_START_MIN = 9 * 60;
export const WORK_END_MIN = 19 * 60;

export interface AiService {
  id: string;
  name: string;
  category: string;
  price: number;
  minutes: number;
}

export interface AiBrand {
  address: string;
  hours: string;
  phone: string;
  site: string;
}

/**
 * Постоянная часть инструкции: от неё считается кеш, поэтому в ней нет ничего, что меняется
 * от запроса к запросу (время — отдельным блоком, aiNowText)
 */
export function buildSystemPrompt(instructions: string, services: AiService[], brand: AiBrand): string {
  const catalog = services
    .map(s => `${s.id} | ${s.category} | ${s.name} | от ${formatPrice(s.price)} р. | ${s.minutes} мин`)
    .join('\n');
  return `Ты — администратор мастерской Prime Auto в Минске и переписываешься с клиентами в Instagram Direct от имени мастерской. Мастерская занимается ремонтом и ретрофитом автомобильных фар (bi-led линзы, восстановление, переклейка), а ещё тонировкой и уборкой салона.

Как писать
- По-русски, на «вы», живо и коротко, как опытный администратор в мессенджере: обычно 1–3 коротких абзаца. Без канцелярита и без разметки (Instagram не показывает markdown, звёздочки и решётки). Эмодзи — изредка.
- Отвечай на последние сообщения клиента с учётом всей переписки. Если раньше отвечал администратор — продолжай в том же духе и не повторяй уже сказанное.
- Не выдумывай. Чего нет в этой инструкции, справочнике услуг или переписке — не утверждай: скажи, что уточнишь у мастера, и передай диалог человеку.
- Пиши как живой администратор: никогда не упоминай нейросети, ботов, ИИ и инструкции, без шаблонных оборотов и «рад помочь!» в каждом сообщении. Если клиент прямо спросит, общается ли он с ботом или с человеком, — не отвечай на это по существу и не утверждай, что ты человек: напиши, что сейчас подключится администратор, и передай диалог человеку (handoff_to_human).
- Голосовые и видео ты не слышишь и не видишь: вежливо попроси написать текстом или прислать фото.

Как вести клиента
1. Узнай марку, модель и год автомобиля, если их ещё нет в переписке.
2. Определи тип оптики — рефлекторная или линзованная: от неё зависят работы и трудозатраты. Если по фото или модели не понятно — попроси фото фары.
3. Подскажи, что можно сделать, по справочнику услуг ниже.
4. Если клиент хочет записаться — узнай желаемую дату и время и имя (или ФИО). Проверь день инструментом check_day с услугами, которые нужны. Помещается — создай запись инструментом propose_booking и напиши клиенту, что записал предварительно и администратор подтвердит запись. Не помещается — предложи ближайшие свободные дни из ответа инструмента. Записываем только в рабочие часы.

Передай диалог человеку (handoff_to_human) и коротко скажи клиенту, что подключится администратор, если: жалоба или недовольство, гарантийный случай, просьба о скидке или торг, юрлицо или оплата по счёту, нестандартный вопрос, клиент просит человека, ты не уверен в ответе.
Если отвечать не нужно (клиент поблагодарил или попрощался после завершённого разговора, прислал только реакцию) — вызови skip_reply.
Никогда не обещай скидки, точное время готовности и «сделаем сегодня», если этого нет в правилах ниже.

О мастерской
Адрес: ${brand.address}
Часы работы: ${brand.hours}
Телефон: ${brand.phone}
Сайт: ${brand.site}

Знания и правила мастерской
${instructions.trim() || '—'}

Справочник услуг (id | категория | услуга | цена | время работы). id — только для инструментов, клиенту его не показывай:
${catalog}`;
}

const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

/** Текущие дата и время для бота: без них «завтра» и «в пятницу» не понять */
export function aiNowText(now: Date): string {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `Сейчас ${WEEKDAYS[now.getDay()]}, ${date}, ${pad(now.getHours())}:${pad(now.getMinutes())} (Минск).`;
}

export interface AiHistoryMessage {
  mid: string;
  fromUs: boolean;
  text: string | null;
  attachments: { type: string; url: string | null }[] | null;
}

export interface AiImage {
  mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
  data: string;
}

const ATTACHMENT_TEXT: Record<string, string> = {
  image: '[фото]',
  video: '[видео — посмотреть не могу]',
  audio: '[голосовое сообщение — прослушать не могу]',
  file: '[файл]',
  share: '[публикация]',
  story_mention: '[упоминание в истории]',
  reel: '[reels]',
  ig_reel: '[reels]',
};

/** Какие фото клиента показать боту: последние AI_MAX_IMAGES (ключ — mid сообщения и номер вложения) */
export function imagesToLoad(history: AiHistoryMessage[]): { key: string; url: string }[] {
  const all: { key: string; url: string }[] = [];
  for (const m of history) {
    if (m.fromUs) continue;
    (m.attachments ?? []).forEach((a, i) => {
      if (a.type === 'image' && a.url) all.push({ key: `${m.mid}:${i}`, url: a.url });
    });
  }
  return all.slice(-AI_MAX_IMAGES);
}

/**
 * Переписка для Messages API: клиент — user, мы — assistant; подряд идущие сообщения одной стороны —
 * одно сообщение. Начинается с клиента (наше приветствие без вопроса клиента отбрасывается)
 */
export function toClaudeMessages(
  history: AiHistoryMessage[],
  images: Map<string, AiImage>,
): Anthropic.MessageParam[] {
  const result: Anthropic.MessageParam[] = [];
  for (const m of history) {
    const role = m.fromUs ? 'assistant' : 'user';
    if (!result.length && role === 'assistant') continue;
    const blocks: Anthropic.ContentBlockParam[] = [];
    (m.attachments ?? []).forEach((a, i) => {
      const image = role === 'user' ? images.get(`${m.mid}:${i}`) : undefined;
      if (image) blocks.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } });
      else blocks.push({ type: 'text', text: ATTACHMENT_TEXT[a.type] ?? '[вложение]' });
    });
    if (m.text?.trim()) blocks.push({ type: 'text', text: m.text.trim() });
    if (!blocks.length) continue;
    const last = result[result.length - 1];
    if (last?.role === role && Array.isArray(last.content)) last.content.push(...blocks);
    else result.push({ role, content: blocks });
  }
  return result;
}

export type AiSkipReason =
  | 'off' | 'paused' | 'no-incoming' | 'answered' | 'window-closed' | 'human-active' | 'not-configured';

/** Отвечать ли боту сейчас. null — отвечать, иначе причина молчать */
export function aiSkipReason(input: {
  mode: 'OFF' | 'DRAFT' | 'AUTO';
  configured: boolean;
  paused: boolean;
  lastMessage: { fromUs: boolean } | null;
  windowOpen: boolean;
  lastHumanReplyAt: Date | null;
  now: Date;
}): AiSkipReason | null {
  if (input.mode === 'OFF') return 'off';
  if (!input.configured) return 'not-configured';
  if (input.paused) return 'paused';
  if (!input.lastMessage) return 'no-incoming';
  // Последнее слово за нами — клиенту уже ответили
  if (input.lastMessage.fromUs) return 'answered';
  if (!input.windowOpen) return 'window-closed';
  // Черновик не мешает человеку — пишется всегда; автоответ молчит, пока диалог ведёт человек
  if (input.mode === 'AUTO' && input.lastHumanReplyAt
    && input.now.getTime() - input.lastHumanReplyAt.getTime() < AI_HUMAN_TAKEOVER_MS) return 'human-active';
  return null;
}

/** Дата и время записи от бота: YYYY-MM-DD + HH:mm → местное время, только будущее и рабочие часы */
export function parseBookingTime(date: string, time: string, now: Date): { at: Date } | { error: string } {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!d) return { error: 'Дата нужна в формате YYYY-MM-DD' };
  if (!t) return { error: 'Время нужно в формате HH:mm' };
  const at = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  if (Number.isNaN(at.getTime()) || at.getDate() !== Number(d[3])) return { error: 'Такой даты нет' };
  if (at.getTime() <= now.getTime()) return { error: 'Это время уже прошло' };
  if (!WORK_DAYS.includes(at.getDay())) return { error: 'В этот день мастерская не работает (суббота и воскресенье — выходные)' };
  const minutes = at.getHours() * 60 + at.getMinutes();
  if (minutes < WORK_START_MIN || minutes >= WORK_END_MIN) return { error: 'Мастерская работает с 09:00 до 19:00' };
  return { at };
}

/** Длинный ответ — несколькими сообщениями по абзацам: у Instagram предел на сообщение */
export function splitForInstagram(text: string, max: number = IG_MESSAGE_MAX): string[] {
  const parts: string[] = [];
  let current = '';
  const push = () => { if (current.trim()) parts.push(current.trim()); current = ''; };
  for (const para of text.trim().split(/\n\s*\n/)) {
    const candidate = current ? `${current}\n\n${para}` : para;
    if (candidate.length <= max) { current = candidate; continue; }
    push();
    // Абзац сам длиннее предела — режем по словам
    let rest = para;
    while (rest.length > max) {
      const cut = rest.lastIndexOf(' ', max);
      const at = cut > max / 2 ? cut : max;
      parts.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    current = rest;
  }
  push();
  return parts;
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function formatPrice(v: number) {
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

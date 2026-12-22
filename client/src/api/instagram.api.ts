import http from './http';

/** open — обычный ответ, humanAgent — с меткой «живой сотрудник» (до 7 дней), closed — ответить нельзя */
export type IgReplyWindow = 'open' | 'humanAgent' | 'closed';

export interface IgDialog {
  igUserId: string;
  username: string | null;
  name: string | null;
  profilePic: string | null;
  lastText: string | null;
  lastFromUs: boolean;
  lastHasAttachments: boolean;
  lastAt: string;
  lastIncomingAt: string | null;
  unread: number;
  /** Бот передал диалог человеку, ему ещё не ответили: причина (может быть пустой); null — не ждёт */
  waitingReason: string | null;
}

export interface IgAttachment {
  type: string;
  /** Ссылка Meta — временная */
  url: string | null;
}

export interface IgMessage {
  id: string;
  mid: string;
  fromUs: boolean;
  text: string | null;
  attachments: IgAttachment[] | null;
  sentAt: string;
  /** Кто ответил из CRM */
  sentByName: string | null;
  /** Ответила нейросеть сама (видно только в CRM) */
  byAi: boolean;
}

/** Запись, которую нейросеть предлагает создать */
export interface IgAiDraftBooking {
  date: string;
  time: string;
  clientName: string;
  car: string;
  phone: string | null;
  serviceIds: string[];
  services: string[];
  amount: number;
  summary: string;
}

/** Часть черновика: «Вас записать?» уходит через паузу после цены */
export interface IgDraftPart {
  text: string;
  delayMs: number;
}

export interface IgDelayed {
  texts: string[];
  sendAt: string;
  /** Не ушло — «Повторить» */
  failed: boolean;
}

/** Нейросеть в диалоге: черновик ответа и пауза */
export interface IgDialogAi {
  /** Черновик: каждая часть уходит клиенту отдельным сообщением, delayMs — пауза перед ней */
  draftParts: IgDraftPart[];
  /** Записи из черновика — по одной на машину */
  draftBookings: IgAiDraftBooking[];
  draftNote: string | null;
  draftAt: string | null;
  /** Отправленный черновик: часть после паузы («Вас записать?») ждёт на сервере */
  delayed: IgDelayed | null;
  paused: boolean;
  pauseReason: string | null;
  /** Бот передал диалог человеку, и клиент ещё ждёт ответа */
  waitingHuman: boolean;
}

export type AiReplyMode = 'OFF' | 'DRAFT' | 'AUTO';

export interface AiReplySettings {
  mode: AiReplyMode;
  model: string;
  instructions: string;
  /** Двухчиповые bi-led под ключ, р. */
  biledPrice: number;
  /** Установка модулей клиента, р. */
  ownModulesPrice: number;
  /** Станции ТО, где с модулями проходят без вопросов — по строке на адрес */
  inspectionStations: string;
  updatedAt: string;
  updatedByName: string | null;
  models: { id: string; label: string }[];
  defaultInstructions: string;
  /** На сервере есть ключ OpenRouter */
  configured: boolean;
  /** Последний запуск не удался */
  lastError: { at: string; message: string } | null;
  last30Days: { runs: number; replies: number; cost: number };
}

export type AiQuestionStatus = 'OPEN' | 'RESOLVED';

/** Вопрос на разбор: бот не знал ответа (AI) или менеджер отправил диалог (MANUAL) */
export interface AiQuestion {
  id: string;
  igUserId: string;
  source: 'AI' | 'MANUAL';
  question: string;
  status: AiQuestionStatus;
  answer: string | null;
  createdByName: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByName: string | null;
  contactName: string | null;
  contactUsername: string | null;
}

/** Прайс стёкол поставщика: цена в $ за сторону, клиенту — (цена + наценка) по курсу НБ */
export interface GlassPriceList {
  markupUsd: number;
  updatedAt: string | null;
  updatedByName: string | null;
  /** Курс доллара Нацбанка; null — не удалось получить */
  usdRate: number | null;
  rows: { id: string; name: string; stock: number; priceUsd: number; clientPrice: number | null }[];
}

export interface IgDialogDetail {
  igUserId: string;
  username: string | null;
  name: string | null;
  profilePic: string | null;
  lastIncomingAt: string | null;
  /** Клиент прочитал наши сообщения до этого времени (если Instagram прислал «прочитано») */
  clientSeenAt: string | null;
  window: IgReplyWindow;
  /** На сервере задан маркер — отправка включена */
  canSend: boolean;
  ai: IgDialogAi;
  messages: IgMessage[];
}

/** Быстрый ответ «Директа» — заготовка текста */
export interface IgQuickReply {
  id: string;
  title: string;
  text: string;
  createdByName: string | null;
}

/** Предел Meta на одно сообщение */
export const IG_MESSAGE_MAX = 1000;

export const instagramApi = {
  dialogs: () =>
    http.get<{ data: IgDialog[] }>('/instagram/dialogs').then(r => r.data.data),

  unreadCount: () =>
    http.get<{ data: { count: number } }>('/instagram/dialogs/unread-count').then(r => r.data.data.count),

  dialog: (igUserId: string) =>
    http.get<{ data: IgDialogDetail }>(`/instagram/dialogs/${igUserId}`).then(r => r.data.data),

  markRead: (igUserId: string) =>
    http.post(`/instagram/dialogs/${igUserId}/read`).then(() => undefined),

  /** «Разобрано» — снять пометку «Нужен ответ» без сообщения клиенту */
  markHandled: (igUserId: string) =>
    http.post(`/instagram/dialogs/${igUserId}/handled`).then(() => undefined),

  send: (igUserId: string, text: string) =>
    http.post<{ data: IgMessage }>(`/instagram/dialogs/${igUserId}/messages`, { text }).then(r => r.data.data),

  /** Части черновика после паузы; afterId — первая отправленная. scheduled: false — клиент уже ответил */
  delayedSchedule: (igUserId: string, parts: IgDraftPart[], afterId: string) =>
    http.post<{ data: { scheduled: boolean } }>(`/instagram/dialogs/${igUserId}/delayed`, { parts, afterId }).then(r => r.data.data),

  delayedSendNow: (igUserId: string) =>
    http.post(`/instagram/dialogs/${igUserId}/delayed/send`).then(() => undefined),

  delayedCancel: (igUserId: string) =>
    http.delete(`/instagram/dialogs/${igUserId}/delayed`).then(() => undefined),

  quickReplies: () =>
    http.get<{ data: IgQuickReply[] }>('/instagram/quick-replies').then(r => r.data.data),

  quickReplyCreate: (data: { title: string; text: string }) =>
    http.post<{ data: IgQuickReply }>('/instagram/quick-replies', data).then(r => r.data.data),

  quickReplyUpdate: (id: string, data: { title: string; text: string }) =>
    http.patch<{ data: IgQuickReply }>(`/instagram/quick-replies/${id}`, data).then(r => r.data.data),

  quickReplyRemove: (id: string) =>
    http.delete(`/instagram/quick-replies/${id}`).then(() => undefined),

  /** Уведомления из Instagram у своего аккаунта */
  notifications: () =>
    http.get<{ data: { muted: boolean } }>('/instagram/notifications').then(r => r.data.data),

  setNotifications: (muted: boolean) =>
    http.put<{ data: { muted: boolean } }>('/instagram/notifications', { muted }).then(r => r.data.data),

  aiSettings: () =>
    http.get<{ data: AiReplySettings }>('/instagram/ai/settings').then(r => r.data.data),

  updateAiSettings: (data: {
    mode: AiReplyMode; model: string; instructions: string; biledPrice: number; ownModulesPrice: number;
    inspectionStations: string;
    /** Текст «Знаний и правил», с которого начали правку */
    baseInstructions: string;
  }) =>
    http.put<{ data: AiReplySettings }>('/instagram/ai/settings', data).then(r => r.data.data),

  /** Черновик ответа сейчас, при любом режиме */
  aiSuggest: (igUserId: string) =>
    http.post<{ data: { outcome: string; note?: string } }>(`/instagram/dialogs/${igUserId}/ai/suggest`).then(r => r.data.data),

  aiDismiss: (igUserId: string) =>
    http.post(`/instagram/dialogs/${igUserId}/ai/dismiss`).then(() => undefined),

  /** Запись из черновика — в «Согласование» */
  aiBooking: (igUserId: string) =>
    http.post<{ data: { ids: string[] } }>(`/instagram/dialogs/${igUserId}/ai/booking`).then(r => r.data.data),

  aiPaused: (igUserId: string, paused: boolean) =>
    http.put(`/instagram/dialogs/${igUserId}/ai/paused`, { paused }).then(() => undefined),

  // ─── Раздел «Нейросеть» ───

  aiQuestions: (status: AiQuestionStatus) =>
    http.get<{ data: AiQuestion[] }>('/instagram/ai/questions', { params: { status } }).then(r => r.data.data),

  aiQuestionsCount: () =>
    http.get<{ data: { count: number } }>('/instagram/ai/questions/count').then(r => r.data.data.count),

  /** «На разбор» в диалоге */
  aiToReview: (igUserId: string, note: string) =>
    http.post<{ data: AiQuestion }>(`/instagram/dialogs/${igUserId}/ai/review`, { note }).then(r => r.data.data),

  aiQuestionUpdate: (id: string, data: { answer?: string | null; status?: AiQuestionStatus }) =>
    http.patch<{ data: AiQuestion }>(`/instagram/ai/questions/${id}`, data).then(r => r.data.data),

  /** Ответ — в конец «Знаний и правил», вопрос разобран */
  aiQuestionToKnowledge: (id: string, text: string) =>
    http.post<{ data: AiQuestion }>(`/instagram/ai/questions/${id}/knowledge`, { text }).then(r => r.data.data),

  aiQuestionRemove: (id: string) =>
    http.delete(`/instagram/ai/questions/${id}`).then(() => undefined),

  aiGlass: () =>
    http.get<{ data: GlassPriceList }>('/instagram/ai/glass').then(r => r.data.data),

  /** Таблица, скопированная из Excel, целиком заменяет прежнюю */
  aiGlassReplace: (text: string) =>
    http.put<{ data: GlassPriceList }>('/instagram/ai/glass', { text }).then(r => r.data.data),

  aiGlassMarkup: (markupUsd: number) =>
    http.put<{ data: GlassPriceList }>('/instagram/ai/glass/markup', { markupUsd }).then(r => r.data.data),
};

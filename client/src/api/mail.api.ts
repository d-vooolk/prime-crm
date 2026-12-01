import http from './http';
import { MailFolder, MailListItem, MailMessage, MailRule, MailRuleInput, MailStatus } from '@/types';

export interface MailListParams {
  /** Адрес ящика; не задан — все ящики */
  account?: string;
  folder: MailFolder;
  page: number;
  pageSize: number;
  q?: string;
  unread?: boolean;
}

export interface SendMailPayload {
  /** Ящик-отправитель */
  account: string;
  /** Получатели через запятую */
  to: string;
  cc?: string;
  subject: string;
  text: string;
  /** Письмо, на которое отвечаем */
  replyToId?: string;
  files: File[];
}

export const mailApi = {
  getList: (params: MailListParams, signal?: AbortSignal) =>
    http.get<{ data: { items: MailListItem[]; total: number } }>('/mail', {
      params: { account: params.account || undefined, folder: params.folder, page: params.page, pageSize: params.pageSize, q: params.q || undefined, unread: params.unread ? '1' : undefined },
      signal,
    }).then(r => r.data.data),

  getUnreadCount: () =>
    http.get<{ data: number }>('/mail/unread-count').then(r => r.data.data),

  getStatus: () =>
    http.get<{ data: MailStatus }>('/mail/status').then(r => r.data.data),

  sync: () =>
    http.post<{ data: MailStatus }>('/mail/sync').then(r => r.data.data),

  /** Открытое письмо сервер помечает прочитанным */
  getMessage: (id: string) =>
    http.get<{ data: MailMessage }>(`/mail/${id}`).then(r => r.data.data),

  setRead: (id: string, isRead: boolean) =>
    http.patch(`/mail/${id}`, { isRead }),

  /** Все в выбранной вкладке ящика (без ящика — во всех) */
  markAllRead: (account: string | undefined, folder: MailFolder) =>
    http.post('/mail/read-all', { account, folder }),

  /** Перенести письмо во вкладку «Уведомления» или обратно во «Входящие» */
  setNotification: (id: string, isNotification: boolean) =>
    http.patch(`/mail/${id}`, { isNotification }),

  getRules: () =>
    http.get<{ data: MailRule[] }>('/mail/rules').then(r => r.data.data),

  /** Правило сразу применяется и к уже пришедшим письмам: applied — сколько писем изменилось */
  saveRule: (id: string | null, input: MailRuleInput) =>
    (id ? http.patch<{ data: { rule: MailRule; applied: number } }>(`/mail/rules/${id}`, input)
      : http.post<{ data: { rule: MailRule; applied: number } }>('/mail/rules', input)).then(r => r.data.data),

  deleteRule: (id: string) =>
    http.delete(`/mail/rules/${id}`),

  /** Перенести в папку «Спам» в ящике и убрать из CRM */
  moveToSpam: (id: string) =>
    http.post(`/mail/${id}/spam`),

  deleteMessage: (id: string) =>
    http.delete(`/mail/${id}`),

  /** Вложение отдаётся только с токеном, поэтому качаем через http, а не ссылкой */
  getAttachment: (id: string) =>
    http.get<Blob>(`/mail/attachments/${id}`, { responseType: 'blob' }).then(r => r.data),

  /** Отправить письмо по SMTP; копия — в «Отправленные» ящика (savedToSent) */
  send: (payload: SendMailPayload) => {
    const form = new FormData();
    form.append('account', payload.account);
    form.append('to', payload.to);
    if (payload.cc) form.append('cc', payload.cc);
    form.append('subject', payload.subject);
    form.append('text', payload.text);
    if (payload.replyToId) form.append('replyToId', payload.replyToId);
    payload.files.forEach(f => form.append('files', f, f.name));
    return http.post<{ data: { savedToSent: boolean } }>('/mail/send', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then(r => r.data.data);
  },
};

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
}

export interface IgDialogDetail {
  igUserId: string;
  username: string | null;
  name: string | null;
  profilePic: string | null;
  lastIncomingAt: string | null;
  window: IgReplyWindow;
  /** На сервере задан маркер — отправка включена */
  canSend: boolean;
  messages: IgMessage[];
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

  send: (igUserId: string, text: string) =>
    http.post<{ data: IgMessage }>(`/instagram/dialogs/${igUserId}/messages`, { text }).then(r => r.data.data),
};

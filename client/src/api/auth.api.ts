import http from './http';
import type { AuthUser } from '@/types';

/** Ответ на запрос кода: sent = false — SMS не ушло, но код (резервный) ввести можно */
export interface CodeRequestResult {
  sent: boolean;
  retryIn: number;
  warning?: string;
}

interface LoginResponse {
  data: { token: string; user: AuthUser };
}

export const authApi = {
  /** Вход по номеру, шаг 1: SMS с кодом */
  requestCode: (phone: string) =>
    http.post<{ data: CodeRequestResult }>('/auth/code', { phone }).then(r => r.data.data),

  /** Шаг 2: код → токен */
  verify: (phone: string, code: string) =>
    http.post<LoginResponse>('/auth/verify', { phone, code }).then(r => r.data.data),

  /** Создатель: войти под сотрудником */
  impersonate: (servicemanId: string) =>
    http.post<LoginResponse>('/auth/impersonate', { servicemanId }).then(r => r.data.data),

  me: (signal?: AbortSignal) =>
    http.get<{ data: AuthUser }>('/auth/me', { signal }).then(r => r.data.data),
};

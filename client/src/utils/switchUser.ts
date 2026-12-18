import { useAuthStore } from '@/store/authStore';
import type { AuthUser } from '@/types';

/**
 * «Сменить пользователя» (Создатель): после смены — полная перезагрузка, чтобы в памяти
 * не осталось данных и счётчиков прошлого аккаунта. Стор пишется в localStorage сразу.
 */
export function openAs(token: string, user: AuthUser) {
  useAuthStore.getState().impersonate(token, user);
  window.location.assign('/schedule');
}

export function returnToOwnAccount() {
  useAuthStore.getState().stopImpersonating();
  window.location.assign('/settings?tab=basic');
}

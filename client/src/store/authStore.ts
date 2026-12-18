import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AuthUser } from '@/types';

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  /** Почему разлогинили (истекла сессия и т.п.) — показывается на странице входа, не сохраняется */
  logoutReason: string | null;
  /** Свой вход Создателя, пока он работает под сотрудником — «Вернуться» восстанавливает его */
  originalAuth: { token: string; user: AuthUser } | null;
  _hasHydrated: boolean;
  setAuth: (token: string, user: AuthUser) => void;
  /** Обновить данные пользователя (роль/имя могли поменяться на сервере) */
  setUser: (user: AuthUser) => void;
  logout: (reason?: string) => void;
  /** Открыть CRM под сотрудником, запомнив свой вход */
  impersonate: (token: string, user: AuthUser) => void;
  /** Вернуться в свой аккаунт */
  stopImpersonating: () => void;
  clearLogoutReason: () => void;
  setHasHydrated: (value: boolean) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      logoutReason: null,
      originalAuth: null,
      _hasHydrated: false,
      setAuth: (token, user) => set({ token, user, logoutReason: null, originalAuth: null }),
      setUser: (user) => set({ user }),
      logout: (reason) => {
        set({ token: null, user: null, logoutReason: reason ?? null, originalAuth: null });
        // PWA убирает с устройства пуш-подписку и кеш данных прошлого пользователя (pwa/index.ts)
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('prime-crm:logout'));
      },
      impersonate: (token, user) => set(s => ({
        token,
        user,
        originalAuth: s.originalAuth ?? (s.token && s.user ? { token: s.token, user: s.user } : null),
      })),
      stopImpersonating: () => set(s => (s.originalAuth ? { ...s.originalAuth, originalAuth: null } : {})),
      clearLogoutReason: () => set({ logoutReason: null }),
      setHasHydrated: (value) => set({ _hasHydrated: value }),
    }),
    {
      name: 'prime-crm-auth',
      partialize: (state) => ({ token: state.token, user: state.user, originalAuth: state.originalAuth }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);

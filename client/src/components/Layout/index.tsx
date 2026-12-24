import React, { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { SideBar } from '@/components/SideBar';
import { BirthdayBanner } from '@/components/BirthdayBanner';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PageLoader } from '@/components/PageLoader';
import { useNotesNotifications } from '@/hooks/useNotesNotifications';
import { canSeeDirect, canSeeNotes } from '@/utils/roles';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ImpersonationBanner } from '@/components/ImpersonationBanner';
import { useWikiPendingCount } from '@/hooks/useWikiPendingCount';
import { useAppResumeRefresh } from '@/hooks/useAppResume';
import { useNotificationNavigation } from '@/hooks/useNotificationNavigation';
import { useInstagramLive } from '@/hooks/useInstagramLive';
import { CallPopup } from '@/components/CallPopup';
import { PullToRefresh } from '@/components/PullToRefresh';
import { PushPrompt } from '@/components/PushPrompt';
import { autoEnablePush } from '@/pwa';
import { useAuthStore } from '@/store/authStore';
import { resetViewportShift, watchViewportShift } from '@/utils/iosViewport';
import styles from './Layout.module.scss';

/**
 * Страховка для iOS: после клавиатуры экран может остаться сдвинутым (см. utils/iosViewport) —
 * тогда модалки уезжают под статус-бар, а нажатия срабатывают со смещением. Возвращаем его
 * на место при смене раздела и когда клавиатура закрылась.
 */
function useResetDocumentScroll() {
  const { pathname } = useLocation();

  useEffect(() => {
    resetViewportShift();
  }, [pathname]);

  useEffect(() => watchViewportShift(), []);
}

export const Layout: React.FC = () => {
  const { pathname } = useLocation();
  const user = useAuthStore(s => s.user);
  const pageRef = useRef<HTMLDivElement>(null);
  useNotesNotifications(canSeeNotes(user));
  useWikiPendingCount();
  useResetDocumentScroll();
  useAppResumeRefresh();
  useNotificationNavigation();
  // «Директ» и счётчик в меню обновляются сразу, как пришло сообщение
  useInstagramLive(canSeeDirect(user));

  // Разрешение на уведомления уже есть — подписываем устройство на пуши вошедшего пользователя
  // (под чужим аккаунтом — нет: подписка устройства остаётся за Создателем)
  const userId = useAuthStore(s => s.user?.id);
  const impersonating = useAuthStore(s => !!s.originalAuth);
  useEffect(() => {
    if (userId && !impersonating) void autoEnablePush();
  }, [userId, impersonating]);

  return (
    <div className={styles.root}>
      <SideBar />
      <main className={styles.main}>
        <ImpersonationBanner />
        <OfflineBanner />
        <PushPrompt />
        <BirthdayBanner />
        <PullToRefresh containerRef={pageRef} />
        <div ref={pageRef} className={styles.pageContent} data-page-scroll>
          {/* Своя граница ошибок и Suspense у контента: меню остаётся на месте, а при переходе в другой раздел ошибка сбрасывается */}
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>
      {/* Сбой карточки звонка не должен закрыть всю CRM */}
      <ErrorBoundary resetKey={pathname} silent>
        <CallPopup />
      </ErrorBoundary>
    </div>
  );
};

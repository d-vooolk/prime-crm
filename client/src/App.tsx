import React, { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ConfigProvider, App as AntApp, Grid } from 'antd';
import { QueryClientProvider } from '@tanstack/react-query';
import ruRU from 'antd/locale/ru_RU';
import dayjs from 'dayjs';
import 'dayjs/locale/ru';
import { Layout } from '@/components/Layout';
import { PrivateRoute } from '@/components/PrivateRoute';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PageLoader } from '@/components/PageLoader';
import { QueryErrorReporter } from '@/components/QueryErrorReporter';
import { LoginPage } from '@/pages/LoginPage';
import { useUiStore } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { useAuthSync } from '@/hooks/useAuthSync';
import { PwaUpdateNotice } from '@/components/PwaUpdateNotice';
import { BackGuard } from '@/components/BackGuard';
import { PrintBlockedNotice } from '@/components/PrintBlockedNotice';
import { queryClient } from '@/lib/queryClient';
import { canSeeAi, canSeeBookings, canSeeCalls, canSeeContacts, canSeeDirect, canSeeMail, canSeeNotes, canSeePath, canSeeSiteLeads, canSeeTasks } from '@/utils/roles';
import { lightTheme, darkTheme } from '@/config/antdTheme';

dayjs.locale('ru');

// Страницы грузятся отдельными чанками: recharts и прочие тяжёлые зависимости не попадают в стартовый бандл
const SchedulePage = lazy(() => import('@/pages/SchedulePage').then(m => ({ default: m.SchedulePage })));
const DashboardPage = lazy(() => import('@/pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
const WikiPage = lazy(() => import('@/pages/WikiPage').then(m => ({ default: m.WikiPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then(m => ({ default: m.SettingsPage })));
const AccountingPage = lazy(() => import('@/pages/AccountingPage').then(m => ({ default: m.AccountingPage })));
const NotesPage = lazy(() => import('@/pages/NotesPage').then(m => ({ default: m.NotesPage })));
const LeadsPage = lazy(() => import('@/pages/LeadsPage').then(m => ({ default: m.LeadsPage })));
const BookingPage = lazy(() => import('@/pages/BookingPage').then(m => ({ default: m.BookingPage })));
const DirectPage = lazy(() => import('@/pages/DirectPage').then(m => ({ default: m.DirectPage })));
const CallsPage = lazy(() => import('@/pages/CallsPage').then(m => ({ default: m.CallsPage })));
const TasksPage = lazy(() => import('@/pages/TasksPage').then(m => ({ default: m.TasksPage })));
const ContactsPage = lazy(() => import('@/pages/ContactsPage').then(m => ({ default: m.ContactsPage })));
const MailPage = lazy(() => import('@/pages/MailPage').then(m => ({ default: m.MailPage })));

const App: React.FC = () => {
  const { theme } = useUiStore();
  // На телефоне виртуальная прокрутка выпадающих списков (JS-эмуляция по touch-событиям)
  // упускает часть жестов, и вместо списка листается модалка под ним. Без неё список —
  // обычный нативный скролл, который не отдаёт прокрутку наружу (см. global.scss).
  const isMobile = !Grid.useBreakpoint().md;
  const user = useAuthStore(s => s.user);
  const token = useAuthStore(s => s.token);

  useAuthSync();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // После выхода кеш справочников предыдущего пользователя не должен достаться следующему
  useEffect(() => {
    if (!token) queryClient.clear();
  }, [token]);

  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider locale={ruRU} theme={theme === 'dark' ? darkTheme : lightTheme} virtual={!isMobile}>
        <AntApp>
          <QueryErrorReporter />
          <PwaUpdateNotice />
          <PrintBlockedNotice />
          <BackGuard />
          <ErrorBoundary>
            <BrowserRouter>
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  <Route path="/login" element={<LoginPage />} />
                  <Route
                    path="/"
                    element={
                      <PrivateRoute>
                        <Layout />
                      </PrivateRoute>
                    }
                  >
                    <Route index element={<Navigate to="/schedule" replace />} />
                    <Route path="schedule" element={<SchedulePage />} />
                    {/* Дашборда и вики нет в облегчённом режиме (после тревожной кнопки) */}
                    <Route path="dashboard" element={canSeePath(user, '/dashboard') ? <DashboardPage /> : <Navigate to="/schedule" replace />} />
                    {/* Справочник переехал в настройки */}
                    <Route path="clients" element={<Navigate to="/settings?tab=clients" replace />} />
                    <Route path="services" element={<Navigate to="/settings?tab=services" replace />} />
                    <Route path="wiki" element={canSeePath(user, '/wiki') ? <WikiPage /> : <Navigate to="/schedule" replace />} />
                    <Route path="accounting" element={<AccountingPage />} />
                    <Route path="notes" element={canSeeNotes(user) ? <NotesPage /> : <Navigate to="/schedule" replace />} />
                    <Route path="leads" element={canSeeSiteLeads(user) ? <LeadsPage /> : <Navigate to="/schedule" replace />} />
                    <Route path="bookings" element={canSeeBookings(user) ? <BookingPage /> : <Navigate to="/schedule" replace />} />
                    <Route path="direct" element={canSeeDirect(user) ? <DirectPage /> : <Navigate to="/schedule" replace />} />
                    {/* Раздел есть, пока Создатель не выключил АТС */}
                    <Route path="calls" element={canSeeCalls(user) ? <CallsPage /> : <Navigate to="/schedule" replace />} />
                    {/* «Нейросеть» — раздел настроек; старый адрес (закладки) ведёт туда */}
                    <Route path="ai" element={<Navigate to={canSeeAi(user) ? '/settings?tab=ai' : '/schedule'} replace />} />
                    <Route path="tasks" element={canSeeTasks(user) ? <TasksPage /> : <Navigate to="/schedule" replace />} />
                    <Route path="contacts" element={canSeeContacts(user) ? <ContactsPage /> : <Navigate to="/schedule" replace />} />
                    <Route path="mail" element={canSeeMail(user) ? <MailPage /> : <Navigate to="/schedule" replace />} />
                    <Route path="settings" element={<SettingsPage />} />
                  </Route>
                </Routes>
              </Suspense>
            </BrowserRouter>
          </ErrorBoundary>
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>
  );
};

export default App;

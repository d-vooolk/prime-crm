/// <reference lib="webworker" />
/**
 * Service worker приложения (PWA). Собирается workbox InjectManifest только в продакшен-сборке.
 *  - оболочка приложения (JS/CSS/HTML) лежит в кеше — открывается мгновенно и без сети;
 *  - фото (/api/uploads) — из кеша: имена файлов уникальны, содержимое не меняется;
 *    видео — всегда из сети: плеер запрашивает его кусками (Range), а CacheFirst отдавал бы
 *    файл целиком — iPhone такое видео не проигрывает;
 *  - данные API (GET) — всегда из сети, а без сети — последний полученный ответ;
 *  - пуш-уведомления и переход по нажатию на них.
 */
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { NAVIGATE_MESSAGE, PENDING_NAV_CACHE, PENDING_NAV_KEY, PendingNavigation, isAppUrl } from './pwa/notificationNavigation';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> };

/** Кеш ответов API: очищается при выходе из аккаунта (сообщение CLEAR_USER_CACHE) */
const API_CACHE = 'prime-api';
const UPLOADS_CACHE = 'prime-uploads';

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Любой переход внутри приложения отдаёт index.html из кеша, кроме API и файлов
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), {
  denylist: [/^\/api\//, /^\/health/],
}));

const VIDEO_FILE = /\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/i;

registerRoute(
  ({ url, request }) => url.pathname.startsWith('/api/uploads/')
    && request.method === 'GET'
    && request.destination !== 'video'
    && !request.headers.has('range')
    && !VIDEO_FILE.test(url.pathname),
  new CacheFirst({
    cacheName: UPLOADS_CACHE,
    plugins: [
      // 0 — непрозрачные ответы, 206 не кешируем (Range-запросы видео)
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true }),
    ],
  }),
);

registerRoute(
  ({ url, request }) => url.pathname.startsWith('/api/')
    && request.method === 'GET'
    && !url.pathname.startsWith('/api/uploads/')
    && !url.pathname.startsWith('/api/auth/')
    && !url.pathname.startsWith('/api/push/')
    // Потоки событий («Директ», расписание) бесконечные — мимо service worker, напрямую в сеть
    && url.pathname !== '/api/instagram/events'
    && url.pathname !== '/api/records/events'
    // Записи разговоров на устройстве не остаются, а звонок «сейчас» из кеша — неправда
    && !/^\/api\/telephony\/(active$|calls\/[^/]+\/recording$)/.test(url.pathname),
  new NetworkFirst({
    cacheName: API_CACHE,
    // Без таймаута: сохранённое показываем только когда сети нет совсем, а не когда сервер
    // считает долго — иначе на медленном отчёте молча показали бы устаревшие цифры
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 3 * 24 * 60 * 60, purgeOnQuotaError: true }),
    ],
  }),
);

// Шрифт Inter с Google Fonts
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
  new StaleWhileRevalidate({
    cacheName: 'prime-fonts',
    plugins: [new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 365 * 24 * 60 * 60 })],
  }),
);

self.addEventListener('message', (event) => {
  // Новая версия ждёт — пользователь нажал «Обновить»
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
  // Выход из аккаунта: данные прошлого пользователя не должны остаться на устройстве
  if (event.data?.type === 'CLEAR_USER_CACHE') {
    event.waitUntil(Promise.all([caches.delete(API_CACHE), caches.delete(UPLOADS_CACHE)]).then(() => undefined));
  }
});

interface PushPayload { title: string; body: string; url?: string; tag?: string; id?: string }

self.addEventListener('push', (event) => {
  let data: PushPayload = { title: 'Prime CRM', body: '' };
  try {
    data = { ...data, ...(event.data?.json() as PushPayload) };
  } catch {
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    tag: data.tag,
    icon: '/icons/icon-192.png',
    badge: '/icons/maskable-192.png',
    // id от сервера — тот же, что вернёт /api/push/recent: переход по нему случится один раз
    data: { url: isAppUrl(data.url) ? data.url : '/schedule', id: data.id },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: string; id?: string } | undefined;
  const url = data?.url || '/schedule';
  event.waitUntil((async () => {
    // Ссылка сначала ложится в кеш — при любом исходе ниже: окно в фоне «заморожено» и сообщение
    // может потерять, а на iPhone свёрнутое приложение иногда не попадает в matchAll, и openWindow()
    // лишь разворачивает его, не переходя по ссылке. Приложение забирает её, когда снова видно
    const pending: PendingNavigation = { id: data?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`, url, at: Date.now() };
    await caches.open(PENDING_NAV_CACHE)
      .then(cache => cache.put(PENDING_NAV_KEY, new Response(JSON.stringify(pending), { headers: { 'Content-Type': 'application/json' } })))
      .catch(() => undefined);

    // Уже открытое окно приложения — переводим его на нужную страницу, иначе открываем новое.
    // Переход делает само приложение по сообщению (useNotificationNavigation): WindowClient.navigate()
    // не работает в окне, которым этот service worker не управляет, и на iOS, а заодно перезагружал бы страницу
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const sameOrigin = windows.filter(w => new URL(w.url).origin === self.location.origin);
    const existing = sameOrigin.find(w => w.focused) ?? sameOrigin.find(w => w.visibilityState === 'visible') ?? sameOrigin[0];
    if (existing) {
      // Сообщение — до focus(): на iOS focus() может не завершиться, и переход не случался
      existing.postMessage({ type: NAVIGATE_MESSAGE, url, id: pending.id });
      await existing.focus().catch(() => undefined);
      return;
    }
    await self.clients.openWindow(url).catch(() => null);
  })());
});

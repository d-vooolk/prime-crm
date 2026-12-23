import crypto from 'crypto';
import { Prisma, PhoneCall, TelephonyNumber, TelephonySettings } from '@prisma/client';
import { prisma } from '../prisma/client';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import type { AuthPayload } from '../middleware/auth.middleware';
import { isLiteMode } from '../utils/liteMode';
import { liveEvents } from '../utils/liveEvents';
import { createThrottle } from '../utils/pushThrottle';
import { logger } from '../utils/logger';
import { hasRole, Role, ROLE_LEVEL, ROLES } from '../utils/roles';
import { bookingService } from './booking.service';
import { mtsPbx, PbxAccess, PbxHistoryCall } from './mtsPbx.provider';
import { pushInBackground, pushService } from './push.service';
import {
  CallEvent, LiveCall, LiveCalls, callConversion, callStats, callbackList, isCallVisible, isSafeRecordUrl, maskSecret,
  normalizeCallPhone, normalizeCallStatus, parsePbxTime, planClosedDays, searchPhoneDigits, toPbxTime, upcomingClosedDays,
} from './telephony.logic';

/** Тема пушей о звонках: кто выключил её у себя (PushMute), уведомлений не получает */
export const CALLS_PUSH_TOPIC = 'calls';

const DAY_MS = 86_400_000;
/** Первая загрузка истории и самый большой пропуск, который догоняем */
const SYNC_MAX_DAYS = 30;
/** Перечитываем и прошлые сутки: оценка и ссылка на запись появляются позже звонка */
const SYNC_OVERLAP_MS = DAY_MS;
/** Историю берём частями: месяц одним ответом мог бы не уложиться в таймаут или обрезаться */
const SYNC_CHUNK_MS = DAY_MS + 60 * 60_000;
/**
 * После каждого звонка — короткая сверка: о пропущенных АТС вебхуком может не сообщать («history» — «после
 * успешного звонка»), и без неё «Перезвонить» опаздывало бы до 10 минут. Дважды: история появляется не сразу
 */
const QUICK_SYNC_DELAYS_MS = [10_000, 60_000];
const QUICK_SYNC_RANGE_MS = 3 * 60 * 60_000;
/** АТС не отвечает дольше — пуш Создателю, раз в сутки */
const SYNC_ALERT_AFTER_MS = 60 * 60_000;
/** За сколько дней показывать «Перезвонить» */
const CALLBACK_DAYS = 14;
/** Один звонок в вебхуке и в истории: id могут отличаться, а номер и время начала — те же */
const SAME_CALL_MS = 5_000;
/** О пропущенном — чуть позже: вдруг ответил другой сотрудник или клиент уже перезвонил */
const MISSED_PUSH_DELAY_MS = 15_000;
const MISSED_PUSH_MAX_AGE_MS = 30 * 60_000;

const live = new LiveCalls();

// ─── Настройки ──────────────────────────────────────

let cached: Promise<TelephonySettings> | null = null;

/** Настройки нужны на каждый запрос — держим в памяти до изменения */
function getSettings(): Promise<TelephonySettings> {
  cached ??= prisma.telephonySettings.findFirst()
    .then(s => s ?? prisma.telephonySettings.create({ data: { crmToken: crypto.randomBytes(24).toString('hex') } }))
    .catch(e => { cached = null; throw e; });
  return cached;
}

/** По очереди: отметка вебхука, сверка и выключатель меняют одну строку — в памяти должна остаться последняя */
let patching: Promise<unknown> = Promise.resolve();
function patchSettings(data: Prisma.TelephonySettingsUpdateInput): Promise<TelephonySettings> {
  const run = patching.then(async () => {
    const { id } = await getSettings();
    const saved = await prisma.telephonySettings.update({ where: { id }, data });
    cached = Promise.resolve(saved);
    return saved;
  });
  patching = run.catch(() => undefined);
  return run;
}

/** Включена ли АТС: в облегчённом режиме её нет */
async function isEnabled(): Promise<boolean> {
  if (await isLiteMode()) return false;
  return (await getSettings()).enabled;
}

function accessOf(s: TelephonySettings): PbxAccess | null {
  return s.domain && s.apiKey ? { domain: s.domain, apiKey: s.apiKey } : null;
}

async function requireAccess(): Promise<PbxAccess> {
  const access = accessOf(await getSettings());
  if (!access) throw new AppError('АТС не подключена: в Настройках → «Виртуальная АТС» нет адреса или ключа', 400);
  return access;
}

const settingsView = (s: TelephonySettings) => ({
  enabled: s.enabled,
  domain: s.domain ?? '',
  apiKeyMask: maskSecret(s.apiKey),
  crmToken: s.crmToken ?? '',
  webhookUrl: `${env.clientUrl.replace(/\/+$/, '')}/api/integrations/mts/webhook`,
  recordingsRole: s.recordingsRole,
  incomingPush: s.incomingPush,
  routeToReceptionist: s.routeToReceptionist,
  aiEnabled: s.aiEnabled,
  aiConfigured: !!env.openrouterApiKey,
  lastSyncAt: s.lastSyncAt,
  lastSyncError: s.lastSyncError,
  lastWebhookAt: s.lastWebhookAt,
});

const canHear = (s: TelephonySettings, user: AuthPayload) => hasRole(user, s.recordingsRole as Role);

// ─── Клиенты по номеру ──────────────────────────────

/** id клиентов по номерам. Телефоны в базе — с маской, поэтому сравниваем по цифрам */
async function clientIdsByPhones(phones: string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(phones.filter(Boolean))];
  if (!wanted.length) return new Map();
  const variants = wanted.flatMap(p => (/^375\d{9}$/.test(p) ? [p, `80${p.slice(3)}`, p.slice(3)] : [p]));
  const rows = await prisma.$queryRaw<{ id: string; digits: string }[]>`
    SELECT id, regexp_replace(phone, '[^0-9]', '', 'g') AS digits FROM "Client"
    WHERE regexp_replace(phone, '[^0-9]', '', 'g') = ANY(${variants}::text[])
  `;
  return new Map(rows.map(r => [normalizeCallPhone(r.digits), r.id]));
}

const carName = (c: { brand: string; model: string } | undefined) => (c ? `${c.brand} ${c.model}` : null);

/** Имя и машина — для списков и уведомлений */
async function clientsByPhones(phones: string[]) {
  const ids = await clientIdsByPhones(phones);
  const clients = ids.size
    ? await prisma.client.findMany({
      where: { id: { in: [...ids.values()] } },
      select: { id: true, name: true, cars: { select: { brand: true, model: true } }, records: { select: { car: { select: { brand: true, model: true } } }, orderBy: { scheduledAt: 'desc' }, take: 1 } },
    })
    : [];
  const byId = new Map(clients.map(c => [c.id, { id: c.id, name: c.name, car: carName(c.records[0]?.car ?? c.cars[0]) }]));
  return new Map([...ids].flatMap(([phone, id]) => { const c = byId.get(id); return c ? [[phone, c] as const] : []; }));
}

/** Карточка звонящего: машины, ближайшая запись, последний визит, заметка */
async function clientCard(phone: string) {
  const id = (await clientIdsByPhones([phone])).get(phone);
  if (!id) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const record = { id: true, scheduledAt: true, car: { select: { brand: true, model: true } }, items: { select: { service: { select: { name: true } } } } } as const;
  const [client, next, last] = await Promise.all([
    prisma.client.findUnique({
      where: { id },
      select: { id: true, name: true, notes: true, cars: { select: { id: true, brand: true, model: true, year: true, plateNumber: true } }, _count: { select: { records: true } } },
    }),
    prisma.record.findFirst({ where: { clientId: id, status: 'ACTIVE', scheduledAt: { gte: today } }, orderBy: { scheduledAt: 'asc' }, select: record }),
    prisma.record.findFirst({ where: { clientId: id, status: 'CLOSED' }, orderBy: { scheduledAt: 'desc' }, select: record }),
  ]);
  if (!client) return null;
  const brief = (r: typeof next) => r && {
    id: r.id, scheduledAt: r.scheduledAt, car: carName(r.car), services: r.items.map(i => i.service.name),
  };
  const { _count, ...rest } = client;
  return { ...rest, visits: _count.records, nextRecord: brief(next), lastVisit: brief(last) };
}

// ─── Сотрудники АТС ─────────────────────────────────

/** Работающие сотрудники с логином АТС */
const mappedStaff = () => prisma.serviceman.findMany({
  where: { isDismissed: false, pbxLogin: { not: null } },
  select: { id: true, name: true, role: true, pbxLogin: true },
});

async function loginOf(user: AuthPayload): Promise<string | null> {
  if (user.isMaster) return null;
  return (await prisma.serviceman.findUnique({ where: { id: user.id }, select: { pbxLogin: true } }))?.pbxLogin ?? null;
}

async function numberNames() {
  const rows = await prisma.telephonyNumber.findMany({ select: { telnum: true, name: true } });
  return new Map(rows.map(n => [n.telnum, n.name || null]));
}

// ─── Уведомления ────────────────────────────────────

/** Входящий: тому, у кого звонит; чей логин неизвестен (общий аппарат) — менеджерам. Клиента видят только они */
async function pushIncoming(event: CallEvent, firstRing: boolean) {
  if (!event.phone || !(await getSettings()).incomingPush) return;
  const [staff, clients, muted] = await Promise.all([
    mappedStaff(), clientsByPhones([event.phone]),
    prisma.pushMute.findMany({ where: { topic: CALLS_PUSH_TOPIC }, select: { userId: true } }),
  ]);
  const client = clients.get(event.phone);
  const payload = {
    title: `Звонит ${client?.name ?? `+${event.phone}`}`,
    body: client ? [client.car, `+${event.phone}`].filter(Boolean).join(' · ') : 'Нового номера нет в базе клиентов',
    url: '/calls',
    tag: `call-${event.phone}`,
    ttl: 45,
  };
  const off = new Set(muted.map(m => m.userId));
  const owners = staff.filter(s => s.pbxLogin === event.user);
  if (owners.length) {
    await pushService.sendToUsers(
      owners.filter(s => (ROLE_LEVEL[s.role ?? ''] ?? 99) <= ROLE_LEVEL[ROLES.MANAGER] && !off.has(s.id)).map(s => s.id), payload,
    );
  } else if (firstRing) {
    await pushService.sendToRoleTopic(ROLES.MANAGER, CALLS_PUSH_TOPIC, payload);
  }
}

function scheduleMissedPush(call: PhoneCall) {
  if (!call.phone || Date.now() - call.startedAt.getTime() > MISSED_PUSH_MAX_AGE_MS) return;
  setTimeout(() => pushInBackground(async () => {
    if (!await isEnabled()) return;
    const waiting = (await openCallbacks()).find(c => c.phone === call.phone);
    if (!waiting) return;
    const client = (await clientsByPhones([call.phone])).get(call.phone);
    await pushService.sendToRoleTopic(ROLES.MANAGER, CALLS_PUSH_TOPIC, {
      title: waiting.missedCount > 1 ? `Пропущенный звонок (${waiting.missedCount})` : 'Пропущенный звонок',
      body: [client?.name, client?.car, `+${call.phone}`].filter(Boolean).join(' · '),
      url: '/calls',
      tag: `call-${call.phone}`,
    });
  }), MISSED_PUSH_DELAY_MS).unref();
}

// ─── Сохранение звонков ─────────────────────────────

export interface CallData {
  callId: string;
  direction: 'IN' | 'OUT';
  status: PhoneCall['status'];
  phone: string;
  startedAt: Date;
  pbxNumber?: string | null;
  userLogin?: string | null;
  userName?: string | null;
  groupName?: string | null;
  waitSec?: number;
  durationSec?: number;
  recordUrl?: string | null;
  rating?: number | null;
  campaign?: string | null;
}

/** Пустые поля не затирают уже известные: вебхук и история присылают разный набор */
const filled = <T extends object>(data: T) =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== '')) as Partial<T>;

/** true — в истории что-то изменилось */
async function upsertCall(data: CallData): Promise<boolean> {
  // Тревожная кнопка сработала посреди сверки — номера клиентов обратно не пишем
  if (await isLiteMode()) return false;
  const existing = await prisma.phoneCall.findUnique({ where: { callId: data.callId } })
    ?? await prisma.phoneCall.findFirst({
      where: {
        phone: data.phone, direction: data.direction,
        // Скрытые номера друг от друга не отличить — сверяем ещё и нашу линию
        ...(!data.phone && { pbxNumber: data.pbxNumber ?? null }),
        startedAt: { gte: new Date(data.startedAt.getTime() - SAME_CALL_MS), lte: new Date(data.startedAt.getTime() + SAME_CALL_MS) },
      },
    });
  if (!existing) {
    const created = await prisma.phoneCall.create({ data: { ...data } });
    if (created.direction === 'IN' && created.status !== 'SUCCESS') scheduleMissedPush(created);
    return true;
  }
  let patch: Partial<CallData> = filled({ ...data, callId: undefined, startedAt: undefined });
  // Отдел: у одного сотрудника «пропущен», другой ответил — звонок состоялся
  if (existing.status === 'SUCCESS' && data.status !== 'SUCCESS') patch = filled({ rating: data.rating, recordUrl: data.recordUrl });
  const changed = Object.entries(patch).some(([key, v]) => existing[key as keyof PhoneCall] !== v);
  if (changed) await prisma.phoneCall.update({ where: { id: existing.id }, data: patch });
  return changed;
}

/** По очереди: вебхук и сверка истории могут принести один звонок одновременно */
let saving: Promise<unknown> = Promise.resolve();
function saveCall(data: CallData): Promise<boolean> {
  const run = saving.then(() => upsertCall(data));
  saving = run.catch(() => undefined);
  return run;
}

/** Логин в истории бывает с адресом АТС: «sales@company.vats.mts.by» */
const loginPart = (raw: string | null | undefined) => raw?.split('@')[0].trim() || null;
const seconds = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const ratingOf = (v: unknown) => (Number(v) > 0 ? Math.round(Number(v)) : null);
const recordLink = (raw: string | null | undefined) => (raw && isSafeRecordUrl(raw) ? raw : null);

function fromHistory(c: PbxHistoryCall): CallData | null {
  const startedAt = parsePbxTime(c.start);
  if (!c.uid || !startedAt) return null;
  const type = (c.type ?? '').toLowerCase();
  return {
    callId: String(c.uid),
    direction: type === 'out' ? 'OUT' : 'IN',
    status: normalizeCallStatus(c.status || (type === 'missed' ? 'missed' : Number(c.duration) > 0 ? 'success' : 'missed')),
    phone: normalizeCallPhone(c.client),
    startedAt,
    pbxNumber: normalizeCallPhone(c.diversion) || null,
    userLogin: loginPart(c.user),
    userName: c.user_name || null,
    groupName: c.group_name || null,
    waitSec: seconds(c.wait),
    durationSec: seconds(c.duration),
    recordUrl: recordLink(c.record),
    rating: ratingOf(c.rating),
  };
}

/** С какого дня считать пропущенные: до включения АТС их в CRM не видели */
async function openCallbacks() {
  const { enabledAt } = await getSettings();
  const since = new Date(Math.max(Date.now() - CALLBACK_DAYS * DAY_MS, enabledAt ? new Date(enabledAt).setHours(0, 0, 0, 0) : 0));
  return callbackList(await prisma.phoneCall.findMany({
    where: { startedAt: { gte: since }, phone: { not: '' } },
    select: { phone: true, direction: true, status: true, startedAt: true, handledAt: true },
  }));
}

/** Звонок для интерфейса. Запись и разбор разговора — только тем, кому разрешено их слушать */
async function present(calls: PhoneCall[], user: AuthPayload) {
  const [settings, clients, staff, numbers] = await Promise.all([
    getSettings(), clientsByPhones(calls.map(c => c.phone)), mappedStaff(), numberNames(),
  ]);
  const hear = canHear(settings, user);
  const names = new Map<string, string[]>();
  for (const s of staff) names.set(s.pbxLogin!, [...(names.get(s.pbxLogin!) ?? []), s.name]);
  return calls.map(c => {
    // Общий логин нескольких сотрудников — кто именно говорил, неизвестно
    const owner = c.userLogin ? names.get(c.userLogin) : undefined;
    return {
      id: c.id,
      direction: c.direction,
      status: c.status,
      phone: c.phone,
      startedAt: c.startedAt,
      waitSec: c.waitSec,
      durationSec: c.durationSec,
      rating: c.rating,
      campaign: c.campaign,
      staffName: (owner?.length === 1 ? owner[0] : null) ?? c.userName ?? c.userLogin ?? c.groupName,
      lineName: c.pbxNumber ? numbers.get(c.pbxNumber) || `+${c.pbxNumber}` : null,
      client: clients.get(c.phone) ?? null,
      hasRecording: hear && !!c.recordUrl,
      canAnalyze: hear && !!c.recordUrl && !!env.openrouterApiKey && settings.aiEnabled,
      aiStatus: hear ? c.aiStatus : null,
      aiSummary: hear ? c.aiSummary : null,
      aiNextStep: hear ? c.aiNextStep : null,
      aiTranscript: hear ? c.aiTranscript : null,
    };
  });
}

let syncing = false;
const syncAlert = createThrottle();

/** История за промежуток. Звонок, который не сохранился, остальных не останавливает */
async function syncRange(access: PbxAccess, from: Date, to: Date) {
  const calls = await mtsPbx.history(access, toPbxTime(from), toPbxTime(to));
  let changed = false;
  for (const c of calls) {
    const data = fromHistory(c);
    if (!data) continue;
    try {
      const saved = await saveCall(data);
      const endedAt = data.startedAt.getTime() + ((data.waitSec ?? 0) + (data.durationSec ?? 0)) * 1000;
      const ended = live.end(data.callId) || live.endFinished(data.phone, endedAt);
      changed = changed || saved || ended;
    } catch (err) {
      logger.error('АТС: звонок из истории не сохранился', { callId: data.callId, err });
    }
  }
  // Одно событие на всю сверку: после первой загрузки месяца страницы не перечитываются сотни раз
  if (changed) liveEvents.publish({ type: 'call', saved: true });
}

let quickSyncs = 0;
function scheduleQuickSync() {
  if (quickSyncs) return;
  quickSyncs = QUICK_SYNC_DELAYS_MS.length;
  for (const delay of QUICK_SYNC_DELAYS_MS) {
    setTimeout(() => {
      quickSyncs -= 1;
      telephonyService.quickSync().catch(err => logger.warn('АТС: короткая сверка не удалась', { err }));
    }, delay).unref();
  }
}

/** Нерабочие дни одного номера: CRM добавляет и удаляет только свои */
async function syncNumberDays(access: PbxAccess, n: TelephonyNumber, desired: string[], now: Date) {
  const routes = Object.values((await mtsPbx.number(access, n.telnum)).custom_routes ?? {});
  let synced = n.syncedDays;
  // Маршрут сменили или убрали — из прежнего наши дни удаляются, иначе клиенты попадали бы в него и дальше
  if (n.syncedRouteId && n.syncedRouteId !== n.closedDayRouteId) {
    const old = routes.find(r => r.id === n.syncedRouteId);
    for (const id of planClosedDays([], old?.calendar_schedule ?? [], synced, now).remove) await mtsPbx.removeClosedDay(access, n.telnum, id);
    synced = [];
    await prisma.telephonyNumber.update({ where: { telnum: n.telnum }, data: { syncedDays: [], syncedRouteId: null } });
  }
  if (!n.closedDayRouteId) return;
  const route = routes.find(r => r.id === n.closedDayRouteId);
  if (!route) throw new AppError(`У номера +${n.telnum} в АТС больше нет выбранного маршрута для нерабочих дней`, 400);
  const { add, remove } = planClosedDays(desired, route.calendar_schedule ?? [], synced, now);
  for (const day of add) {
    await mtsPbx.addClosedDay(access, n.telnum, route.id, day);
    // Сразу, а не в конце: оборвётся на середине — добавленные дни останутся «нашими»
    await prisma.telephonyNumber.update({ where: { telnum: n.telnum }, data: { syncedDays: { push: day }, syncedRouteId: route.id } });
  }
  for (const id of remove) await mtsPbx.removeClosedDay(access, n.telnum, id);
  await prisma.telephonyNumber.update({
    where: { telnum: n.telnum },
    data: { syncedDays: desired.filter(d => add.includes(d) || synced.includes(d)) },
  });
}

async function syncAllClosedDays() {
  if (!await isEnabled()) return;
  const access = accessOf(await getSettings());
  if (!access) return;
  const numbers = await prisma.telephonyNumber.findMany({
    where: { OR: [{ closedDayRouteId: { not: null } }, { syncedRouteId: { not: null } }] },
  });
  if (!numbers.length) return;
  const now = new Date();
  const desired = upcomingClosedDays((await bookingService.getSettings()).closedDays, now);
  // Сбой одного номера не мешает остальным
  let failure: unknown = null;
  for (const n of numbers) await syncNumberDays(access, n, desired, now).catch(err => { failure ??= err; });
  if (failure) throw failure;
}
/** По очереди: две сверки сразу добавили бы один день дважды */
let closedDaysRun: Promise<unknown> = Promise.resolve();

export const telephonyService = {
  isEnabled,
  getSettings,
  canHear,

  // ─── Настройки (только Создатель) ─────────────────

  async settings() {
    return settingsView(await getSettings());
  },

  async updateSettings(data: {
    enabled?: boolean; domain?: string; apiKey?: string; recordingsRole?: Role;
    incomingPush?: boolean; routeToReceptionist?: boolean; aiEnabled?: boolean;
  }) {
    const before = await getSettings();
    const { enabled, ...rest } = data;
    // Адрес сменился без нового ключа — старый ключ на чужой адрес не отправляем
    const domainChanged = rest.domain !== undefined && rest.domain !== (before.domain ?? '');
    if (domainChanged && before.apiKey && !rest.apiKey && rest.domain) {
      throw new AppError('Адрес АТС изменился — введите ключ заново', 400);
    }
    const toggled = enabled !== undefined && enabled !== before.enabled;
    const saved = await patchSettings({ ...rest, ...(toggled && { enabled, ...(enabled && { enabledAt: new Date() }) }) });
    if (toggled) {
      live.clear();
      logger.info('Виртуальная АТС', { enabled });
      liveEvents.publish({ type: 'telephony' });
    }
    if (saved.enabled && (toggled || rest.apiKey)) {
      telephonyService.sync().catch(err => logger.warn('АТС: история не загрузилась', { err }));
      // Пока АТС была выключена, нерабочие дни могли поменяться
      telephonyService.syncClosedDays().catch(err => logger.warn('АТС: нерабочие дни не обновились', { err }));
    }
    return settingsView(saved);
  },

  /** Новый ключ для запросов АТС к нам: старый перестаёт действовать сразу */
  async resetToken() {
    return settingsView(await patchSettings({ crmToken: crypto.randomBytes(24).toString('hex') }));
  },

  /** Проверка подключения и всё, что нужно для настройки: логины и номера из АТС, сотрудники CRM */
  async directory() {
    const access = await requireAccess();
    const [users, numbers, saved, staff] = await Promise.all([
      mtsPbx.users(access),
      mtsPbx.numbers(access),
      prisma.telephonyNumber.findMany(),
      prisma.serviceman.findMany({
        where: { isDismissed: false, role: { not: null } }, select: { id: true, name: true, role: true, pbxLogin: true }, orderBy: { name: 'asc' },
      }),
    ]);
    const known = new Map(saved.map(n => [n.telnum, n]));
    return {
      users: users.map(u => ({ login: u.login, name: u.name || u.login, ext: u.ext ?? null })),
      staff,
      numbers: numbers.map(n => {
        const telnum = normalizeCallPhone(n.telnum) || n.telnum;
        const own = known.get(telnum);
        return {
          telnum,
          name: own?.name ?? n.name ?? '',
          clientSourceId: own?.clientSourceId ?? null,
          closedDayRouteId: own?.closedDayRouteId ?? null,
          routes: Object.values(n.custom_routes ?? {}).map(r => ({ id: r.id, name: r.name || r.id })),
        };
      }),
    };
  },

  async saveDirectory(data: {
    staff: { id: string; pbxLogin: string | null }[];
    numbers: { telnum: string; name?: string | null; clientSourceId: string | null; closedDayRouteId: string | null }[];
  }) {
    await prisma.$transaction(async (tx) => {
      for (const s of data.staff) await tx.serviceman.update({ where: { id: s.id }, data: { pbxLogin: s.pbxLogin } });
      for (const { telnum, ...n } of data.numbers) {
        await tx.telephonyNumber.upsert({ where: { telnum }, create: { telnum, ...n }, update: n });
      }
    });
    try {
      await telephonyService.syncClosedDays();
    } catch (err) {
      throw new AppError(`Сохранено, но нерабочие дни в АТС не обновились: ${err instanceof AppError ? err.message : 'ошибка'}`, 502);
    }
  },

  // ─── Запросы от АТС ───────────────────────────────

  async crmToken() {
    return (await getSettings()).crmToken ?? '';
  },

  /** Отметка «АТС до нас достучалась» — для настроек, не чаще раза в минуту */
  async markWebhook() {
    const { lastWebhookAt } = await getSettings();
    if (!lastWebhookAt || Date.now() - lastWebhookAt.getTime() > 60_000) await patchSettings({ lastWebhookAt: new Date() });
  },

  onEvent(event: CallEvent) {
    live.list();
    const firstRing = !live.has(event.callId);
    live.apply(event);
    liveEvents.publish({ type: 'call' });
    if (!live.has(event.callId)) scheduleQuickSync();
    if (event.type === 'INCOMING' || event.type === 'TRANSFERRED') pushInBackground(() => pushIncoming(event, firstRing));
  },

  async onHistory(data: CallData) {
    const ended = live.end(data.callId);
    if (await saveCall(data) || ended) liveEvents.publish({ type: 'call', saved: true });
  },

  async onRating(callId: string, rating: number) {
    // Звонка ещё нет — оценка придёт со сверкой истории
    const { count } = await prisma.phoneCall.updateMany({ where: { callId }, data: { rating } });
    if (count) liveEvents.publish({ type: 'call', saved: true });
  },

  /** Имя клиента для экрана телефона и, если включено, кому отдать звонок */
  async contact(rawPhone: string) {
    const phone = normalizeCallPhone(rawPhone);
    const client = (await clientsByPhones([phone])).get(phone);
    if (!client) return {};
    const contact = { contact_name: [client.name, client.car].filter(Boolean).join(' · ') };
    if (!(await getSettings()).routeToReceptionist) return contact;
    const record = await prisma.record.findFirst({
      where: { clientId: client.id, status: { not: 'CANCELLED' }, receptionist: { not: null } },
      orderBy: { scheduledAt: 'desc' },
      select: { receptionistRef: { select: { pbxLogin: true, isDismissed: true } } },
    });
    const owner = record?.receptionistRef;
    return owner?.pbxLogin && !owner.isDismissed ? { ...contact, responsible: owner.pbxLogin } : contact;
  },

  // ─── Раздел «Звонки» ──────────────────────────────

  /** Звонки, которые идут сейчас и касаются этого пользователя, — с карточкой клиента */
  async active(user: AuthPayload) {
    const calls = live.list();
    if (!calls.length) return [];
    const [login, staff, numbers] = await Promise.all([loginOf(user), mappedStaff(), numberNames()]);
    const mapped = new Set(staff.map(s => s.pbxLogin!));
    const sources = new Map((await prisma.telephonyNumber.findMany({
      where: { clientSource: { isActive: true } }, select: { telnum: true, clientSourceId: true },
    })).map(n => [n.telnum, n.clientSourceId]));
    return Promise.all(calls.filter(c => isCallVisible(c, login, mapped)).map(async (c: LiveCall) => ({
      callId: c.callId,
      phone: c.phone,
      direction: c.direction,
      state: c.state,
      startedAt: new Date(c.startedAt),
      lineName: c.pbxNumber ? numbers.get(c.pbxNumber) || `+${c.pbxNumber}` : null,
      clientSourceId: (c.pbxNumber && sources.get(c.pbxNumber)) || null,
      client: c.phone ? await clientCard(c.phone) : null,
    })));
  },

  async list(query: { page: number; pageSize: number; type: 'all' | 'in' | 'out' | 'missed'; search?: string; phone?: string }, user: AuthPayload) {
    const and: Prisma.PhoneCallWhereInput[] = [];
    if (query.type === 'in') and.push({ direction: 'IN', status: 'SUCCESS' });
    if (query.type === 'out') and.push({ direction: 'OUT' });
    if (query.type === 'missed') and.push({ direction: 'IN', status: { not: 'SUCCESS' } });
    if (query.phone !== undefined) and.push({ phone: normalizeCallPhone(query.phone) || '—' });
    if (query.search) {
      const digits = searchPhoneDigits(query.search);
      if (digits.length >= 3) {
        and.push({ phone: { contains: digits } });
      } else {
        const clients = await prisma.client.findMany({
          where: { name: { contains: query.search, mode: 'insensitive' } }, select: { phone: true }, take: 500,
        });
        and.push({ phone: { in: clients.map(c => normalizeCallPhone(c.phone)).filter(Boolean) } });
      }
    }
    const where = { AND: and };
    const [calls, total] = await Promise.all([
      prisma.phoneCall.findMany({
        where, orderBy: { startedAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize,
      }),
      prisma.phoneCall.count({ where }),
    ]);
    return { data: await present(calls, user), total };
  },

  async callbacks() {
    const list = await openCallbacks();
    const [clients, sources, lastCalls, numbers] = await Promise.all([
      clientsByPhones(list.map(c => c.phone)),
      prisma.telephonyNumber.findMany({ where: { clientSource: { isActive: true } }, select: { telnum: true, clientSourceId: true } }),
      prisma.phoneCall.findMany({
        where: { phone: { in: list.map(c => c.phone) }, direction: 'IN' },
        orderBy: { startedAt: 'desc' }, distinct: ['phone'], select: { phone: true, pbxNumber: true },
      }),
      numberNames(),
    ]);
    const lines = new Map(lastCalls.map(c => [c.phone, c.pbxNumber]));
    return list.map(c => {
      const line = lines.get(c.phone);
      return {
        ...c,
        client: clients.get(c.phone) ?? null,
        lineName: line ? numbers.get(line) || `+${line}` : null,
        clientSourceId: sources.find(s => s.telnum === line)?.clientSourceId ?? null,
      };
    });
  },

  async callbacksCount() {
    return (await openCallbacks()).length;
  },

  /** «Разобрано»: до — время последнего показанного пропущенного, более новый звонок останется в списке */
  async handle(phone: string, until: Date, user: AuthPayload) {
    await prisma.phoneCall.updateMany({
      where: { phone, direction: 'IN', status: { not: 'SUCCESS' }, handledAt: null, startedAt: { lte: until } },
      data: { handledAt: new Date(), handledByName: user.name },
    });
    liveEvents.publish({ type: 'call', saved: true });
  },

  /** Звонок по клику: АТС сначала звонит сотруднику, потом соединяет с клиентом */
  async makeCall(rawPhone: string, user: AuthPayload) {
    const access = await requireAccess();
    const phone = normalizeCallPhone(rawPhone);
    if (!phone) throw new AppError('Некорректный номер', 400);
    const login = await loginOf(user);
    if (!login) throw new AppError('Вам не назначен логин АТС — его выбирает Создатель в Настройках → «Виртуальная АТС»', 400);
    await mtsPbx.makeCall(access, login, phone);
  },

  /** Своя линия: логин и принимает ли звонки; АТС не ответила — null */
  async myLine(user: AuthPayload) {
    const login = await loginOf(user);
    const access = accessOf(await getSettings());
    const { muted } = await telephonyService.notifications(user.id);
    if (!login || !access) return { login, receiving: null, muted };
    return { login, receiving: await mtsPbx.receiving(access, login).catch(() => null), muted };
  },

  async setReceiving(on: boolean, user: AuthPayload) {
    const login = await loginOf(user);
    if (!login) throw new AppError('Вам не назначен логин АТС', 400);
    await mtsPbx.setReceiving(await requireAccess(), login, on);
  },

  async notifications(userId: string) {
    const mute = await prisma.pushMute.findUnique({ where: { userId_topic: { userId, topic: CALLS_PUSH_TOPIC } } });
    return { muted: !!mute };
  },

  async setNotifications(userId: string, muted: boolean) {
    const key = { userId, topic: CALLS_PUSH_TOPIC };
    if (muted) await prisma.pushMute.upsert({ where: { userId_topic: key }, create: key, update: {} });
    else await prisma.pushMute.deleteMany({ where: key });
    return { muted };
  },

  async recording(id: string, user: AuthPayload) {
    const settings = await getSettings();
    if (!canHear(settings, user)) throw new AppError('Недостаточно прав', 403);
    const call = await prisma.phoneCall.findUnique({ where: { id }, select: { recordUrl: true } });
    if (!call?.recordUrl) throw new AppError('У звонка нет записи', 404);
    return mtsPbx.recording(await requireAccess(), call.recordUrl);
  },

  /** from и to — включительно */
  async analytics(from: Date, to: Date) {
    const end = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
    const calls = await prisma.phoneCall.findMany({
      where: { startedAt: { gte: from, lt: end } },
      select: {
        phone: true, direction: true, status: true, startedAt: true, waitSec: true, durationSec: true,
        userLogin: true, userName: true, pbxNumber: true, rating: true,
      },
    });
    const ids = await clientIdsByPhones(calls.filter(c => c.direction === 'IN').map(c => c.phone));
    const phoneById = new Map([...ids].map(([phone, id]) => [id, phone]));
    const records = ids.size
      ? await prisma.record.findMany({
        // Перенесённые из старой программы — только история
        where: { clientId: { in: [...ids.values()] }, createdAt: { gte: from }, importKey: null, status: { not: 'CANCELLED' } },
        select: { clientId: true, createdAt: true },
      })
      : [];
    const [staff, numbers] = await Promise.all([mappedStaff(), numberNames()]);
    const stats = callStats(calls);
    return {
      ...stats,
      byStaff: stats.byStaff.map(s => {
        const owners = staff.filter(m => m.pbxLogin === s.login);
        return owners.length === 1 ? { ...s, name: owners[0].name } : s;
      }),
      byNumber: stats.byNumber.map(n => ({ ...n, name: numbers.get(n.number) || `+${n.number}` })),
      conversion: callConversion(calls, records.map(r => ({ phone: phoneById.get(r.clientId)!, createdAt: r.createdAt }))),
    };
  },

  async blacklist() {
    return mtsPbx.blacklist(await requireAccess());
  },

  async block(rawPhone: string, comment: string) {
    const phone = normalizeCallPhone(rawPhone);
    if (!phone) throw new AppError('Некорректный номер', 400);
    await mtsPbx.block(await requireAccess(), phone, comment);
  },

  async unblock(telnum: string) {
    await mtsPbx.unblock(await requireAccess(), telnum);
  },

  // ─── Фоновые задачи ───────────────────────────────

  /** Сверка истории: звонки, которые АТС не смогла передать (перезапуск, обрыв связи), не теряются */
  async sync() {
    if (syncing || !await isEnabled()) return;
    const settings = await getSettings();
    const access = accessOf(settings);
    if (!access) return;
    syncing = true;
    try {
      const now = Date.now();
      const oldest = now - SYNC_MAX_DAYS * DAY_MS;
      let from = Math.max(oldest, settings.lastSyncAt ? settings.lastSyncAt.getTime() - SYNC_OVERLAP_MS : oldest);
      while (from < now) {
        const to = Math.min(now, from + SYNC_CHUNK_MS);
        await syncRange(access, new Date(from), new Date(to));
        // После каждой части: оборвётся — продолжим отсюда, а не с начала месяца
        await patchSettings({ lastSyncAt: new Date(to), lastSyncError: null });
        from = to;
        if (from < now && !await isEnabled()) return;
      }
    } catch (err) {
      const message = err instanceof AppError ? err.message : 'Не удалось сохранить историю звонков';
      // Тревожная кнопка могла удалить строку настроек — исходная ошибка важнее
      await patchSettings({ lastSyncError: message }).catch(() => undefined);
      if (settings.lastSyncAt && Date.now() - settings.lastSyncAt.getTime() > SYNC_ALERT_AFTER_MS && syncAlert.allow('sync', DAY_MS)) {
        pushInBackground(() => pushService.sendToCreators({
          title: 'Виртуальная АТС не отвечает',
          body: `${message}. Звонки в CRM не обновляются`.slice(0, 200),
          url: '/settings?tab=telephony',
          tag: 'telephony-sync-error',
        }));
      }
      throw err;
    } finally {
      syncing = false;
    }
  },

  /** Последние часы — сразу после звонка. Время полной сверки не двигает */
  async quickSync() {
    if (syncing || !await isEnabled()) return;
    const access = accessOf(await getSettings());
    if (!access) return;
    const now = Date.now();
    await syncRange(access, new Date(now - QUICK_SYNC_RANGE_MS), new Date(now));
  },

  /** После тревожной кнопки: забыть ключи и звонки в памяти и то, что успело записаться во время очистки */
  async forgetAll() {
    cached = null;
    live.clear();
    await saving;
    await prisma.phoneCall.deleteMany();
  },

  /** «Нерабочие дни» из «Согласования» → особенные дни номеров, у которых выбран маршрут */
  syncClosedDays(): Promise<void> {
    const run = closedDaysRun.then(syncAllClosedDays);
    closedDaysRun = run.catch(() => undefined);
    return run;
  },
};

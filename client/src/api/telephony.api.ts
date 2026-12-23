import http from './http';

export type CallDirection = 'IN' | 'OUT';
export type CallStatus = 'SUCCESS' | 'MISSED' | 'CANCEL' | 'BUSY' | 'NOT_AVAILABLE' | 'NOT_ALLOWED' | 'NOT_FOUND';
export type CallsFilter = 'all' | 'in' | 'out' | 'missed';

/** Клиент из базы, которому принадлежит номер */
export interface CallClient { id: string; name: string; car: string | null }

export interface PhoneCall {
  id: string;
  direction: CallDirection;
  status: CallStatus;
  /** Только цифры; пусто — номер скрыт */
  phone: string;
  startedAt: string;
  waitSec: number;
  durationSec: number;
  rating: number | null;
  campaign: string | null;
  staffName: string | null;
  /** Наш номер, на который звонили */
  lineName: string | null;
  client: CallClient | null;
  hasRecording: boolean;
  canAnalyze: boolean;
  aiStatus: 'PENDING' | 'DONE' | 'ERROR' | null;
  aiSummary: string | null;
  aiNextStep: string | null;
  aiTranscript: string | null;
}

export interface Callback {
  phone: string;
  missedCount: number;
  lastMissedAt: string;
  attempts: number;
  client: CallClient | null;
  lineName: string | null;
  clientSourceId: string | null;
}

interface CallRecordBrief { id: string; scheduledAt: string; car: string | null; services: string[] }

/** Звонок, который идёт сейчас, — для карточки входящего */
export interface ActiveCall {
  callId: string;
  phone: string;
  direction: CallDirection;
  state: 'ringing' | 'talking';
  startedAt: string;
  lineName: string | null;
  clientSourceId: string | null;
  client: {
    id: string;
    name: string;
    notes: string | null;
    visits: number;
    cars: { id: string; brand: string; model: string; year: string; plateNumber: string | null }[];
    nextRecord: CallRecordBrief | null;
    lastVisit: CallRecordBrief | null;
  } | null;
}

export interface CallsAnalyticsData {
  incoming: number;
  answered: number;
  missed: number;
  outgoing: number;
  outgoingAnswered: number;
  avgWaitSec: number;
  avgTalkSec: number;
  avgRating: number | null;
  byDay: { date: string; answered: number; missed: number; outgoing: number }[];
  byHour: { hour: number; answered: number; missed: number }[];
  byStaff: { login: string; name: string; incoming: number; outgoing: number; talkSec: number; avgRating: number | null }[];
  byNumber: { number: string; name: string; answered: number; missed: number }[];
  /** Сколько разных номеров звонило и сколько из них записалось в течение недели */
  conversion: { callers: number; booked: number };
}

export interface TelephonySettings {
  enabled: boolean;
  domain: string;
  apiKeyMask: string;
  crmToken: string;
  webhookUrl: string;
  recordingsRole: string;
  incomingPush: boolean;
  routeToReceptionist: boolean;
  aiEnabled: boolean;
  aiConfigured: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  lastWebhookAt: string | null;
}

export type TelephonySettingsPatch = Partial<Pick<TelephonySettings,
  'enabled' | 'domain' | 'recordingsRole' | 'incomingPush' | 'routeToReceptionist' | 'aiEnabled'>> & { apiKey?: string };

export interface TelephonyDirectory {
  users: { login: string; name: string; ext: string | null }[];
  staff: { id: string; name: string; role: string | null; pbxLogin: string | null }[];
  numbers: {
    telnum: string;
    name: string;
    clientSourceId: string | null;
    closedDayRouteId: string | null;
    routes: { id: string; name: string }[];
  }[];
}

export interface MyLine { login: string | null; receiving: boolean | null; muted: boolean }
export interface BlockedNumber { telnum: string; comment?: string; week?: number; year?: number }

const data = <T>(p: Promise<{ data: { data: T } }>) => p.then(r => r.data.data);

export const telephonyApi = {
  active: () => data<ActiveCall[]>(http.get('/telephony/active')),
  calls: (params: { page: number; pageSize: number; type?: CallsFilter; search?: string; phone?: string }) =>
    http.get<{ data: PhoneCall[]; total: number }>('/telephony/calls', { params }).then(r => r.data),
  /** Запись — файлом через наш сервер: ссылка в <audio> не передала бы вход */
  recording: (id: string) => http.get<Blob>(`/telephony/calls/${id}/recording`, { responseType: 'blob' }).then(r => r.data),
  analyze: (id: string) => http.post(`/telephony/calls/${id}/analyze`),
  callbacks: () => data<Callback[]>(http.get('/telephony/callbacks')),
  callbacksCount: () => data<{ count: number }>(http.get('/telephony/callbacks/count')).then(d => d.count),
  handle: (phone: string, until: string) => http.post('/telephony/callbacks/handle', { phone, until }),
  makeCall: (phone: string) => http.post('/telephony/make-call', { phone }),
  analytics: (from: string, to: string) => data<CallsAnalyticsData>(http.get('/telephony/analytics', { params: { from, to } })),
  myLine: () => data<MyLine>(http.get('/telephony/my-line')),
  setReceiving: (on: boolean) => http.put('/telephony/my-line/receiving', { on }),
  setMuted: (muted: boolean) => http.put('/telephony/my-line/notifications', { muted }),
  blacklist: () => data<BlockedNumber[]>(http.get('/telephony/blacklist')),
  block: (phone: string, comment?: string) => http.post('/telephony/blacklist', { phone, comment }),
  unblock: (telnum: string) => http.delete('/telephony/blacklist', { params: { telnum } }),

  settings: () => data<TelephonySettings>(http.get('/telephony/settings')),
  updateSettings: (patch: TelephonySettingsPatch) => data<TelephonySettings>(http.put('/telephony/settings', patch)),
  resetToken: () => data<TelephonySettings>(http.post('/telephony/settings/token')),
  directory: () => data<TelephonyDirectory>(http.get('/telephony/directory')),
  saveDirectory: (d: Pick<TelephonyDirectory, 'staff' | 'numbers'>) => http.put('/telephony/directory', {
    staff: d.staff.map(s => ({ id: s.id, pbxLogin: s.pbxLogin })),
    numbers: d.numbers.map(({ routes: _routes, ...n }) => n),
  }),
};

import { describe, expect, it } from 'vitest';
import {
  CallEvent, CallbackCall, LiveCalls, StatsCall, callConversion, callStats, callbackList, isCallVisible, isSafeRecordUrl,
  normalizeCallPhone, normalizeCallStatus, normalizeDomain, parseCallAnalysis, parsePbxTime, searchPhoneDigits, planClosedDays, toPbxTime, upcomingClosedDays,
} from './telephony.logic';

const at = (min: number) => new Date(Date.UTC(2026, 11, 23, 9, min));

describe('разбор данных АТС', () => {
  it('номера', () => {
    expect(normalizeCallPhone('+375 (29) 123-45-67')).toBe('375291234567');
    expect(normalizeCallPhone('80291234567')).toBe('375291234567');
    expect(normalizeCallPhone('291234567')).toBe('375291234567');
    expect(normalizeCallPhone('701')).toBe('');
    expect(normalizeCallPhone('anonymous')).toBe('');
  });
  it('время в обоих форматах и обратно', () => {
    expect(parsePbxTime('20170703T121110Z')?.toISOString()).toBe('2017-07-03T12:11:10.000Z');
    expect(parsePbxTime('2022-01-20T08:59:22Z')?.toISOString()).toBe('2022-01-20T08:59:22.000Z');
    expect(parsePbxTime('вчера')).toBeNull();
    expect(toPbxTime(new Date('2017-07-03T12:11:10.500Z'))).toBe('20170703T121110Z');
  });
  it('статусы в любом регистре, незнакомый — не состоялся', () => {
    expect(normalizeCallStatus('Success')).toBe('SUCCESS');
    expect(normalizeCallStatus('NotAvailable')).toBe('NOT_AVAILABLE');
    expect(normalizeCallStatus('что-то')).toBe('MISSED');
  });
  it('адрес АТС', () => {
    expect(normalizeDomain('https://Company.vats.mts.by/crmapi/v1')).toBe('company.vats.mts.by');
    expect(normalizeDomain('127.0.0.1')).toBeNull();
    expect(normalizeDomain('localhost')).toBeNull();
    expect(normalizeDomain('user@evil.by')).toBeNull();
  });
  it('запись скачивается только по https с обычного домена', () => {
    expect(isSafeRecordUrl('https://records.mts.by/a.mp3')).toBe(true);
    for (const url of ['http://records.mts.by/a.mp3', 'https://127.0.0.1/a', 'https://postgres/a', 'https://[::1]/a', 'https://a.internal/x', 'file:///etc/passwd']) {
      expect(isSafeRecordUrl(url)).toBe(false);
    }
  });
});

describe('searchPhoneDigits', () => {
  it('8029… и 029… находят номер с 375', () => {
    for (const q of ['8 029 123-45', '029 123-45', '29 123-45']) expect(searchPhoneDigits(q)).toBe('2912345');
    expect(searchPhoneDigits('+375 (29) 1')).toBe('375291');
  });
});

describe('callbackList', () => {
  const call = (min: number, patch: Partial<CallbackCall> = {}): CallbackCall =>
    ({ phone: '375291234567', direction: 'IN', status: 'MISSED', startedAt: at(min), handledAt: null, ...patch });

  it('несколько звонков одного клиента — одна строка', () => {
    expect(callbackList([call(1), call(3), call(5, { direction: 'OUT', status: 'BUSY' })]))
      .toEqual([{ phone: '375291234567', missedCount: 2, lastMissedAt: at(3), attempts: 1 }]);
  });
  it('разговор в любую сторону закрывает, новый пропущенный — открывает снова', () => {
    expect(callbackList([call(1), call(2, { direction: 'OUT', status: 'SUCCESS' })])).toEqual([]);
    expect(callbackList([call(1), call(2, { status: 'SUCCESS' }), call(3)])).toHaveLength(1);
  });
  it('«Разобрано» закрывает, скрытый номер не показывается', () => {
    expect(callbackList([call(1, { handledAt: at(9) })])).toEqual([]);
    expect(callbackList([call(1, { phone: '' })])).toEqual([]);
  });
});

describe('LiveCalls', () => {
  const event = (type: CallEvent['type'], user = 'anna', patch: Partial<CallEvent> = {}): CallEvent =>
    ({ type, callId: 'c1', phone: '375291234567', user, pbxNumber: null, direction: 'IN', ...patch });

  it('отдел звонит у двоих, один ответил — второй звонок не закрывает', () => {
    const live = new LiveCalls();
    live.apply(event('INCOMING', 'anna'));
    live.apply(event('INCOMING', 'oleg'));
    expect(live.list()).toMatchObject([{ state: 'ringing', ringing: ['anna', 'oleg'] }]);
    live.apply(event('ACCEPTED', 'oleg'));
    live.apply(event('CANCELLED', 'anna'));
    expect(live.list()).toMatchObject([{ state: 'talking', talker: 'oleg' }]);
    live.apply(event('INCOMING', 'anna'));
    expect(live.list()[0].state).toBe('talking');
    live.apply(event('COMPLETED', 'oleg'));
    expect(live.list()).toEqual([]);
  });
  it('никто не ответил — закрывается, когда сбросилось у всех', () => {
    const live = new LiveCalls();
    live.apply(event('INCOMING', 'anna'));
    live.apply(event('INCOMING', 'oleg'));
    live.apply(event('CANCELLED', 'anna'));
    expect(live.list()).toHaveLength(1);
    live.apply(event('CANCELLED', 'oleg'));
    expect(live.list()).toEqual([]);
  });
  it('перевод: «завершён» от первого не убирает карточку, пока у второго звонит', () => {
    const live = new LiveCalls();
    live.apply(event('ACCEPTED', 'anna'));
    live.apply(event('TRANSFERRED', 'oleg'));
    live.apply(event('COMPLETED', 'anna'));
    expect(live.list()).toMatchObject([{ state: 'ringing', ringing: ['oleg'] }]);
  });
  it('новый id у того же номера — одна карточка', () => {
    const live = new LiveCalls();
    live.apply(event('TRANSFERRED', 'oleg'));
    live.apply(event('ACCEPTED', 'oleg', { callId: 'c2' }));
    live.apply(event('INCOMING', 'anna', { callId: 'c3', phone: '375297654321' }));
    expect(live.list().map(c => c.callId)).toEqual(['c2', 'c3']);
  });
  it('звонок уже в истории — карточка закрывается, новый звонок остаётся', () => {
    const live = new LiveCalls();
    live.apply(event('ACCEPTED'), 1_000);
    expect(live.endFinished('375291234567', 500)).toBe(false);
    expect(live.endFinished('375291234567', 60_000)).toBe(true);
    expect(live.list(60_000)).toEqual([]);
  });
  it('перевод: «завершён» от первого не обрывает разговор второго', () => {
    const live = new LiveCalls();
    live.apply(event('ACCEPTED', 'anna'));
    live.apply(event('TRANSFERRED', 'oleg'));
    live.apply(event('ACCEPTED', 'oleg'));
    live.apply(event('COMPLETED', 'anna'));
    expect(live.list()).toMatchObject([{ talker: 'oleg' }]);
  });
  it('исходящий без ответа и потерянное «завершён»', () => {
    const live = new LiveCalls();
    live.apply(event('OUTGOING', 'anna', { direction: 'OUT' }), 0);
    expect(live.list(1000)).toHaveLength(1);
    expect(live.list(10 * 60_000)).toEqual([]);
  });
  it('кому показать', () => {
    const live = new LiveCalls();
    live.apply(event('INCOMING', 'anna'));
    const mapped = new Set(['anna', 'oleg']);
    const ringing = live.list()[0];
    expect(isCallVisible(ringing, 'anna', mapped)).toBe(true);
    expect(isCallVisible(ringing, 'oleg', mapped)).toBe(false);
    expect(isCallVisible(ringing, null, mapped)).toBe(true);
    live.apply(event('ACCEPTED', 'anna'));
    expect(isCallVisible(live.list()[0], null, mapped)).toBe(false);
    // Общий аппарат ни за кем не закреплён — разговор видят все
    expect(isCallVisible(live.list()[0], null, new Set())).toBe(true);
  });
});

describe('аналитика', () => {
  const call = (patch: Partial<StatsCall>): StatsCall => ({
    phone: '375291234567', direction: 'IN', status: 'SUCCESS', startedAt: at(0), waitSec: 10, durationSec: 60,
    userLogin: 'anna', userName: 'Анна', pbxNumber: '375170000000', rating: null, ...patch,
  });
  it('считает принятые, пропущенные и сотрудников', () => {
    const s = callStats([call({ rating: 5 }), call({ status: 'MISSED', userLogin: null, durationSec: 0 }), call({ direction: 'OUT', durationSec: 120 })]);
    expect(s).toMatchObject({ incoming: 2, answered: 1, missed: 1, outgoing: 1, avgWaitSec: 10, avgTalkSec: 90, avgRating: 5 });
    expect(s.byStaff).toEqual([{ login: 'anna', name: 'Анна', incoming: 1, outgoing: 1, talkSec: 180, avgRating: 5 }]);
    expect(s.byNumber).toEqual([{ number: '375170000000', answered: 1, missed: 1 }]);
  });
  it('конверсия: запись до звонка и позже недели не считается', () => {
    const calls = ['1111111', '2222222', '3333333'].map(phone => call({ phone }));
    expect(callConversion(calls, [
      { phone: '1111111', createdAt: at(30) },
      { phone: '2222222', createdAt: new Date(at(0).getTime() - 1000) },
      { phone: '3333333', createdAt: new Date(at(0).getTime() + 8 * 86_400_000) },
    ])).toEqual({ callers: 3, booked: 1 });
  });
});

describe('нерабочие дни', () => {
  const now = new Date(2026, 11, 23);
  it('ежегодные — на год вперёд, прошедшие разовые — нет', () => {
    expect(upcomingClosedDays(['12-25', '01-01', '02-29', '2026-11-01', '2026-12-31'], now)).toEqual(['2026-12-25', '2026-12-31', '2027-01-01']);
  });
  it('чужие дни не удаляет, покрытые интервалом не добавляет', () => {
    const existing = [
      { id: 'holiday', start: '2026-12-31T00:00:00', end: '2027-01-07T23:59:00' },
      { id: 'ours', start: '2027-05-09T00:00:00', end: '2027-05-09T23:59:00' },
      { id: 'alien', start: '2027-06-01T00:00:00', end: '2027-06-01T23:59:00' },
    ];
    expect(planClosedDays(['2026-12-25', '2027-01-01'], existing, ['2027-05-09'], now)).toEqual({ add: ['2026-12-25'], remove: ['ours'] });
  });
});

describe('parseCallAnalysis', () => {
  it('JSON в обёртке, пустой ответ', () => {
    expect(parseCallAnalysis('```json\n{"summary":"Bi-led на A6","nextStep":"","transcript":"Клиент: да"}\n```'))
      .toEqual({ summary: 'Bi-led на A6', nextStep: null, transcript: 'Клиент: да' });
    expect(parseCallAnalysis('не вышло')).toBeNull();
    expect(parseCallAnalysis('{"summary":""}')).toBeNull();
  });
});

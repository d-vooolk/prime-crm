import { EventEmitter } from 'events';
import { Request, Response } from 'express';

/**
 * События для открытых страниц CRM (Server-Sent Events): «в диалоге Instagram что-то изменилось» —
 * страница сразу перечитывает список и диалог, не дожидаясь опроса; «изменилось „Согласование“» — список
 * и бейдж в меню; «изменились записи» — расписание. Потоков два: у «Директа» (менеджер и выше) и у записей
 * (все роли, работает и в облегчённом режиме) — каждый отдаёт только свои типы событий. Шина в памяти: сервер один.
 * Само событие без данных — права проверяет обычный запрос, который страница сделает в ответ
 */
export type LiveEvent = { type: 'instagram'; igUserId: string } | { type: 'booking' } | { type: 'records' }
  /** Звонок начался, принят или закончился — карточка звонка. saved — изменилась и история («Звонки», счётчик) */
  | { type: 'call'; saved?: boolean }
  /** Виртуальную АТС включили или выключили — страницы перечитывают пользователя */
  | { type: 'telephony' };

const DIRECT_EVENTS: readonly LiveEvent['type'][] = ['instagram', 'booking', 'call', 'telephony'];
export const RECORDS_EVENTS: readonly LiveEvent['type'][] = ['records'];

const bus = new EventEmitter();
// Подписчик — каждая открытая вкладка
bus.setMaxListeners(0);

/** nginx закрывает молчащее соединение через 60 с — пинг чаще */
export const LIVE_PING_MS = 25_000;
/** Поток живёт ограниченно: переподключение заново проверяет вход и роль (отозванная сессия, увольнение) */
export const LIVE_MAX_AGE_MS = 15 * 60_000;

export const liveEvents = {
  publish(event: LiveEvent) {
    bus.emit('event', event);
  },

  /** Поток событий в ответ на запрос; закрывается сам через LIVE_MAX_AGE_MS */
  stream(req: Request, res: Response, types: readonly LiveEvent['type'][] = DIRECT_EVENTS) {
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // nginx перед сервером не копит ответ, а отдаёт сразу
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 3000\n\n');

    const onEvent = (event: LiveEvent) => {
      if (!types.includes(event.type)) return;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const ping = setInterval(() => res.write(': ping\n\n'), LIVE_PING_MS);
    const expire = setTimeout(() => res.end(), LIVE_MAX_AGE_MS);
    bus.on('event', onEvent);
    req.on('close', () => {
      clearInterval(ping);
      clearTimeout(expire);
      bus.off('event', onEvent);
    });
  },
};

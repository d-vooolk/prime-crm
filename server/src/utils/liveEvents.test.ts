import { EventEmitter } from 'events';
import { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIVE_MAX_AGE_MS, LIVE_PING_MS, liveEvents } from './liveEvents';

function fakeStream() {
  const req = new EventEmitter();
  const written: string[] = [];
  const res = {
    ended: false,
    headers: {} as Record<string, string>,
    status() { return this; },
    set(h: Record<string, string>) { Object.assign(this.headers, h); return this; },
    flushHeaders() {},
    write(chunk: string) { written.push(chunk); return true; },
    end() { this.ended = true; },
  };
  liveEvents.stream(req as unknown as Request, res as unknown as Response);
  return { req, res, written };
}

describe('liveEvents', () => {
  afterEach(() => vi.useRealTimers());

  it('отдаёт события подписчику, nginx не буферизует', () => {
    const { req, res, written } = fakeStream();
    expect(res.headers['Content-Type']).toContain('text/event-stream');
    expect(res.headers['X-Accel-Buffering']).toBe('no');
    liveEvents.publish({ type: 'instagram', igUserId: '123' });
    expect(written).toContain('data: {"type":"instagram","igUserId":"123"}\n\n');
    req.emit('close');
  });

  it('после закрытия соединения событий больше нет', () => {
    const { req, written } = fakeStream();
    req.emit('close');
    const before = written.length;
    liveEvents.publish({ type: 'instagram', igUserId: '1' });
    expect(written.length).toBe(before);
  });

  it('пингует, чтобы nginx не закрыл соединение, и закрывает поток по сроку', () => {
    vi.useFakeTimers();
    const { req, res, written } = fakeStream();
    vi.advanceTimersByTime(LIVE_PING_MS);
    expect(written).toContain(': ping\n\n');
    vi.advanceTimersByTime(LIVE_MAX_AGE_MS);
    expect(res.ended).toBe(true);
    req.emit('close');
  });
});

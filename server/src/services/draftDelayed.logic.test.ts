import { describe, expect, it } from 'vitest';
import { asDraftDelayed, draftDelayedView, resumeDelay, takeReadyParts } from './draftDelayed.logic';

const part = (text: string, delayMs = 0) => ({ text, delayMs });

describe('takeReadyParts', () => {
  it('первая часть уходит, даже если у неё есть пауза — она уже выждана', () => {
    expect(takeReadyParts([part('Вас записать?', 30_000)])).toEqual({ ready: [part('Вас записать?', 30_000)], rest: [] });
  });
  it('до следующей паузы — вместе, дальше — ждёт', () => {
    const [a, b, c, d] = [part('a', 30_000), part('b'), part('c', 30_000), part('d')];
    expect(takeReadyParts([a, b, c, d])).toEqual({ ready: [a, b], rest: [c, d] });
  });
});

describe('resumeDelay', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  it('время ещё не пришло — доотсчитывает', () => expect(resumeDelay('2026-12-22T10:00:20Z', now)).toBe(20_000));
  it('немного опоздали — сразу', () => expect(resumeDelay('2026-12-22T09:55:00Z', now)).toBe(1000));
  it('сервер лежал долго — не отправляет', () => expect(resumeDelay('2026-12-22T09:40:00Z', now)).toBeNull());
});

describe('draftDelayedView', () => {
  it('пусто или мусор — null', () => {
    expect(asDraftDelayed(null)).toBeNull();
    expect(draftDelayedView({ parts: [] })).toBeNull();
  });
  it('отдаёт тексты и признак сбоя', () => {
    expect(draftDelayedView({ parts: [part('a', 1), part('b')], since: 's', sendAt: 't', by: 'И', failed: true }))
      .toEqual({ texts: ['a', 'b'], sendAt: 't', failed: true });
  });
});

import { describe, expect, it } from 'vitest';
import { dragDownTransform, lockAxis, maskOpacity, swipeAction } from './imagePreviewSwipe';

describe('lockAxis', () => {
  it('дрожание пальца — ещё не жест', () => {
    expect(lockAxis(5, 6)).toBeNull();
  });

  it('ось — по преобладающему направлению', () => {
    expect(lockAxis(-30, 10)).toBe('x');
    expect(lockAxis(8, 25)).toBe('y');
  });
});

describe('swipeAction', () => {
  const width = 400;

  it('влево дальше четверти экрана — следующее фото, вправо — предыдущее', () => {
    expect(swipeAction('x', { dx: -120, dy: 0, dt: 500, width })).toBe('next');
    expect(swipeAction('x', { dx: 120, dy: 0, dt: 500, width })).toBe('prev');
  });

  it('короткое медленное движение возвращает фото', () => {
    expect(swipeAction('x', { dx: -80, dy: 0, dt: 500, width })).toBeNull();
  });

  it('быстрый взмах листает и с короткого движения', () => {
    expect(swipeAction('x', { dx: -40, dy: 0, dt: 60, width })).toBe('next');
    expect(swipeAction('x', { dx: -15, dy: 0, dt: 10, width })).toBeNull();
  });

  it('вниз дальше 90 px — закрыть, вверх — ничего', () => {
    expect(swipeAction('y', { dx: 0, dy: 120, dt: 300, width })).toBe('close');
    expect(swipeAction('y', { dx: 0, dy: 60, dt: 50, width })).toBeNull();
    expect(swipeAction('y', { dx: 0, dy: -200, dt: 100, width })).toBeNull();
  });
});

describe('жест вниз', () => {
  it('фон светлеет по мере движения, но не до конца', () => {
    expect(maskOpacity(0)).toBe(1);
    expect(maskOpacity(-100)).toBe(1);
    expect(maskOpacity(225)).toBeCloseTo(0.5);
    expect(maskOpacity(1000)).toBeCloseTo(0.22);
  });

  it('фото уменьшается не меньше чем до 85%', () => {
    expect(dragDownTransform(150)).toBe('translate3d(0, 150px, 0) scale(0.9)');
    expect(dragDownTransform(900)).toBe('translate3d(0, 900px, 0) scale(0.85)');
    expect(dragDownTransform(-50)).toBe('translate3d(0, 0px, 0) scale(1)');
  });
});

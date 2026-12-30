import { describe, expect, it } from 'vitest';
import { lastDeltaPct, monthGoal, yearGoal } from './gamification';

describe('monthGoal', () => {
  const series = [
    { year: 2026, month: 8, value: 100 },
    { year: 2026, month: 9, value: 200 },
    { year: 2026, month: 10, value: 150 },
  ];

  it('цель — лучший из прошлых месяцев', () => {
    expect(monthGoal(series, 2026, 10)).toMatchObject({ current: 150, best: 200, previous: 200, progress: 0.75, isRecord: false, deltaPct: -25 });
  });

  it('рекорд, если текущий выше всех прошлых', () => {
    expect(monthGoal(series, 2026, 9)).toMatchObject({ best: 100, isRecord: true, progress: 1, deltaPct: 100 });
  });

  it('январь сравнивается с декабрём прошлого года', () => {
    const goal = monthGoal([{ year: 2025, month: 12, value: 50 }, { year: 2026, month: 1, value: 75 }], 2026, 1);
    expect(goal.previous).toBe(50);
    expect(goal.deltaPct).toBe(50);
  });

  it('без истории сравнивать не с чем', () => {
    expect(monthGoal([], 2026, 10)).toMatchObject({ current: 0, best: 0, progress: 0, isRecord: false, deltaPct: null });
  });
});

describe('yearGoal', () => {
  const point = (year: number, month: number, value: number) => ({ year, month, value });

  it('цель — тот же месяц прошлого года, а не лучший', () => {
    const series = [point(2024, 2, 900), point(2025, 2, 300), point(2025, 7, 500), point(2026, 1, 700), point(2026, 2, 250)];
    expect(yearGoal(series, 2026, 2)).toMatchObject({ kind: 'year', current: 250, target: { year: 2025, month: 2, value: 300 } });
  });

  it('этого месяца в прошлом году нет — прошлый месяц', () => {
    expect(yearGoal([point(2025, 7, 500), point(2025, 4, 0), point(2026, 3, 200), point(2026, 4, 100)], 2026, 4))
      .toMatchObject({ kind: 'month', current: 100, target: { year: 2026, month: 3, value: 200 } });
    expect(yearGoal([point(2025, 12, 200)], 2026, 1)).toMatchObject({ kind: 'month', target: { year: 2025, month: 12 } });
  });

  it('сравнивать не с чем', () => {
    expect(yearGoal([point(2026, 4, 100)], 2026, 4)).toBeNull();
  });
});

describe('lastDeltaPct', () => {
  it('изменение последнего значения', () => {
    expect(lastDeltaPct([100, 120])).toBeCloseTo(20);
    expect(lastDeltaPct([0, 120])).toBeNull();
    expect(lastDeltaPct([5])).toBeNull();
  });
});

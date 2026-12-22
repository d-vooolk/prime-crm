import { describe, expect, it } from 'vitest';
import { PreviousItem, takePrevious } from './dealItems.service';
import { getPeriodRange } from './analytics.service';

const prev = (over: Partial<PreviousItem>): PreviousItem => ({
  serviceId: 's1', equipmentId: null, equipmentCost: null, netProfit: 10, servicemanName: null, servicemanSplit: null, salaryPercents: null, ...over,
});

describe('takePrevious', () => {
  it('одинаковые услуги различаются по сотруднику, каждая берётся один раз', () => {
    const rest = [prev({ servicemanName: 'Иван' }), prev({ servicemanName: 'Пётр' })];
    expect(takePrevious(rest, { serviceId: 's1', servicemanName: 'Пётр', equipmentId: null })?.servicemanName).toBe('Пётр');
    expect(takePrevious(rest, { serviceId: 's1', servicemanName: 'Пётр', equipmentId: null })?.servicemanName).toBe('Иван');
    expect(takePrevious(rest, { serviceId: 's1', servicemanName: 'Пётр', equipmentId: null })).toBeUndefined();
  });
});

describe('getPeriodRange', () => {
  it.each([
    ['воскресенье', new Date(2026, 11, 27, 12), 21],
    ['понедельник', new Date(2026, 11, 21, 12), 21],
    ['среда', new Date(2026, 11, 23, 12), 21],
  ])('неделя в %s начинается с понедельника', (_day, now, monday) => {
    const { from } = getPeriodRange('week', now);
    expect([from.getDate(), from.getHours()]).toEqual([monday, 0]);
  });
});

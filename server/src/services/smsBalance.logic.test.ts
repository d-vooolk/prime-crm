import { describe, expect, it } from 'vitest';
import { balanceStep, lowBalanceText } from './smsBalance.logic';

describe('balanceStep', () => {
  const at = new Date();
  it('упал ниже порога — предупредить один раз', () => {
    expect(balanceStep(9.99, 10, null)).toBe('notify');
    expect(balanceStep(5, 10, at)).toBeNull();
  });
  it('пополнили — следующее падение предупредит снова', () => {
    expect(balanceStep(10, 10, at)).toBe('reset');
    expect(balanceStep(35, 10, null)).toBeNull();
  });
  it('порог 0 — не предупреждать', () => expect(balanceStep(0, 0, null)).toBeNull());
});

it('текст помещается в одно SMS', () => {
  expect(lowBalanceText(9999.999, 'BYN').length).toBeLessThanOrEqual(70);
});

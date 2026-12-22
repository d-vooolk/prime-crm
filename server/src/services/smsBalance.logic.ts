/**
 * Предупреждение о низком балансе sms.by — одно на каждое падение ниже порога:
 * notify — предупредить, reset — счёт пополнили, следующее падение снова предупредит
 */
export function balanceStep(balance: number, limit: number, notifiedAt: Date | null): 'notify' | 'reset' | null {
  const low = limit > 0 && balance < limit;
  if (low) return notifiedAt ? null : 'notify';
  return notifiedAt ? 'reset' : null;
}

/** До 70 знаков — одно SMS кириллицей */
export function lowBalanceText(balance: number, currency: string): string {
  return `Prime CRM: на sms.by осталось ${balance.toFixed(2)} ${currency}. Пополните счёт`;
}

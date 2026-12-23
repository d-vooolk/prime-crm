import type { Record } from '@/types';
import { roundMoney } from '@/utils/formatters';

export type PaymentMethod = 'CASH' | 'CARD' | 'SPLIT' | 'CURRENCY';

export const PAYMENT_METHOD_LABELS: { [K in PaymentMethod]: { letter: string; title: string } } = {
  CASH: { letter: 'Н', title: 'Наличными' },
  CARD: { letter: 'Б', title: 'Безнал' },
  SPLIT: { letter: 'Р', title: 'Раздельная оплата' },
  CURRENCY: { letter: 'В', title: 'Оплата валютой' },
};

type PaidRecord = Pick<Record, 'deal' | 'items'>;

const isCurrency = (r: PaidRecord) => !!r.deal?.currencyPayments?.length
  || r.items.some(i => i.prepaidCurrency && (i.prepaidAmount || 0) > 0);

/**
 * Рублёвые части оплаты закрытой сделки: предоплаты (нал/РС) и остаток
 * (разбивка нал/карта или весь одним способом)
 */
export function paymentParts(r: PaidRecord): { cash: number; card: number } {
  const deal = r.deal;
  if (!deal) return { cash: 0, card: 0 };
  let cash = 0;
  let card = 0;
  for (const i of r.items) {
    const amount = Math.max(0, i.prepaidAmount || 0);
    if (i.prepaidByCard) card += amount;
    else cash += amount;
  }
  const remaining = Math.max(0, roundMoney(deal.finalPrice - cash - card));
  if (deal.splitCardAmount != null) {
    card += Math.max(0, deal.splitCardAmount);
    cash += Math.max(0, deal.splitCashAmount ?? 0);
  } else if (deal.isPaidByBankTransfer) {
    card += remaining;
  } else {
    cash += remaining;
  }
  return { cash: roundMoney(cash), card: roundMoney(card) };
}

/**
 * Как оплачена закрытая сделка. Валюта (в остатке или в предоплате) — «В»; есть и нал, и безнал — «Р».
 * Сделки нет — null.
 */
export function paymentMethodOf(r: PaidRecord): PaymentMethod | null {
  if (!r.deal) return null;
  if (isCurrency(r)) return 'CURRENCY';
  const { cash, card } = paymentParts(r);
  if (cash > 0 && card > 0) return 'SPLIT';
  if (cash > 0 || card > 0) return card > 0 ? 'CARD' : 'CASH';
  // Сделка на 0 р. — способ, выбранный при закрытии
  return r.deal.isPaidByBankTransfer ? 'CARD' : 'CASH';
}

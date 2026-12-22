const HOUR = 60 * 60 * 1000;

export interface SmsFailureNotice {
  /** Одинаковые сбои объединяются: по этому ключу пуш уходит не чаще everyMs */
  key: string;
  everyMs: number;
  title: string;
  body: string;
  url: string;
}

/** Не сбой одного сообщения, а аккаунта sms.by: не уходит ничего, пока не исправят */
const ACCOUNT_ERROR = /оплат|баланс|средств|лимит|токен|token|balance|авториз/i;
const NUMBER_ERROR = /номер|phone/i;

/** SMS клиенту не ушло — что сообщить менеджерам и как часто */
export function smsFailureNotice(error: string, recordId: string, clientName: string): SmsFailureNotice {
  if (ACCOUNT_ERROR.test(error)) {
    return {
      key: 'account', everyMs: 6 * HOUR, title: 'SMS клиентам не уходят',
      body: `sms.by: ${error}`.slice(0, 200), url: '/settings?tab=sms',
    };
  }
  const url = `/schedule?record=${encodeURIComponent(recordId)}`;
  if (NUMBER_ERROR.test(error)) {
    return { key: `record:${recordId}`, everyMs: 24 * HOUR, title: 'SMS не ушло: проверьте номер', body: `${clientName}: ${error}`.slice(0, 200), url };
  }
  return { key: 'other', everyMs: 3 * HOUR, title: 'SMS клиенту не ушло', body: `${clientName}: ${error}`.slice(0, 200), url };
}

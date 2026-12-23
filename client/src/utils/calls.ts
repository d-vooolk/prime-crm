import type { CallDirection, CallStatus } from '@/api/telephony.api';

/** 375291234567 → +375 (29) 123-45-67; другая страна — «+цифры»; пусто — номер скрыт */
export function formatCallPhone(digits: string): string {
  if (!digits) return 'Скрытый номер';
  const m = /^375(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(digits);
  return m ? `+375 (${m[1]}) ${m[2]}-${m[3]}-${m[4]}` : `+${digits}`;
}

/** Длительность разговора: 0:45, 12:03, 1:02:03 */
export function formatCallDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(Math.floor(sec % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const OUT_LABELS: Record<CallStatus, string> = {
  SUCCESS: 'Исходящий',
  MISSED: 'Не ответили',
  CANCEL: 'Отменён',
  BUSY: 'Занято',
  NOT_AVAILABLE: 'Недоступен',
  NOT_ALLOWED: 'Направление запрещено',
  NOT_FOUND: 'Номер не найден',
};

export function callLabel(direction: CallDirection, status: CallStatus): string {
  if (direction === 'OUT') return OUT_LABELS[status];
  return status === 'SUCCESS' ? 'Входящий' : 'Пропущенный';
}

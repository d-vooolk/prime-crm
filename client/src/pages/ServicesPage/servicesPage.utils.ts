import dayjs, { Dayjs } from 'dayjs';
import type { ServicemanPayload } from '@/api/services.api';
import type { Serviceman, ServicemanBadgeType } from '@/types';

/** День рождения для списка сотрудников: дата и признак «сегодня» (год не важен) */
export function birthdayInfo(birthday: string | null | undefined, today: Dayjs = dayjs()) {
  if (!birthday) return null;
  const bd = dayjs(birthday);
  const isToday = bd.month() === today.month() && bd.date() === today.date();
  return { text: bd.format('DD.MM.YYYY'), isToday };
}

/** Разделитель тысяч для InputNumber: 12500 → «12 500» */
export const formatThousands = (v: string | number | undefined) =>
  `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export interface ServicemanFormValues {
  name: string;
  position?: string;
  role?: string;
  /** Телефон для входа по маске +375 (XX) XXX-XX-XX */
  phone?: string;
  isReceptionist?: boolean;
  isPerformer?: boolean;
  showInDashboard?: boolean;
  inSalaryFund?: boolean;
  badge?: ServicemanBadgeType | null;
  birthday?: Dayjs | null;
  profitPercent?: number | null;
  baseSalary?: number | null;
}

/** Цифры номера после 375 (то, что набрано в маске) */
const phoneTail = (masked: string | undefined) => (masked ?? '').replace(/\D/g, '').replace(/^375/, '');

/** Телефон в маске набран частично — форма не сохраняется */
export const isPartialPhone = (masked: string | undefined) => {
  const tail = phoneTail(masked);
  return tail.length > 0 && tail.length < 9;
};

/** 375291234567 → +375 (29) 123-45-67 (как в маске поля) */
export function formatPhoneMask(phone: string | null | undefined): string {
  const m = /^375(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone ?? '');
  return m ? `+375 (${m[1]}) ${m[2]}-${m[3]}-${m[4]}` : '+375 ';
}

/** Данные формы сотрудника → тело запроса. Пустой телефон — null: сотрудник не сможет войти */
export function buildServicemanPayload(values: ServicemanFormValues): ServicemanPayload & { name: string } {
  return {
    name: values.name,
    position: values.position,
    // Очищенная роль — null: undefined не ушло бы в запросе, и прежние права остались бы
    role: values.role || null,
    phone: phoneTail(values.phone).length === 9 ? `375${phoneTail(values.phone)}` : null,
    isReceptionist: !!values.isReceptionist,
    isPerformer: !!values.isPerformer,
    showInDashboard: values.showInDashboard ?? true,
    inSalaryFund: values.inSalaryFund ?? true,
    badge: values.badge ?? null,
    birthday: values.birthday ? values.birthday.toISOString() : null,
    profitPercent: values.profitPercent ?? 0,
    baseSalary: values.baseSalary ?? 0,
  };
}

/** Значения формы при редактировании */
export function servicemanToFormValues(row: Serviceman): ServicemanFormValues {
  return {
    name: row.name,
    position: row.position,
    role: row.role,
    phone: formatPhoneMask(row.phone),
    profitPercent: row.profitPercent ?? 0,
    baseSalary: row.baseSalary ?? 0,
    isReceptionist: row.isReceptionist,
    isPerformer: !!row.isPerformer,
    showInDashboard: row.showInDashboard ?? true,
    inSalaryFund: row.inSalaryFund ?? true,
    badge: row.badge ?? null,
    birthday: row.birthday ? dayjs(row.birthday) : null,
  };
}

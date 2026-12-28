import React from 'react';
import { Checkbox, Input, Select } from 'antd';
import dayjs from 'dayjs';
import { Serviceman } from '@/types';
import { useServicemen } from '@/hooks/useReferenceData';
import { useAuthStore } from '@/store/authStore';
import { hasStaffAndCash } from '@/utils/roles';
import { DatePicker } from '@/components/Shared/DatePicker';
import { renderServicemanOption, servicemanLabelRender, toServicemanOption } from '@/components/ServicemanBadge';
import { RecordFormData } from '../../types';
import { withMainServiceman } from '../../calc';
import { FormErrors } from '../../recordForm';
import { Block, Field, Fields } from '../Block';
import styles from './ScheduleFields.module.scss';

interface Props {
  data: RecordFormData;
  errors: FormErrors;
  onChange: (data: Partial<RecordFormData>) => void;
  /** Окно сделки: основной сотрудник — над услугами */
  hideServiceman?: boolean;
  /** Запись переносят на другое время: отправить ли клиенту SMS */
  reschedule?: { notify: boolean; onChange: (notify: boolean) => void };
}

const EMPTY_SERVICEMEN: Serviceman[] = [];

// Рабочие часы 09–19, минуты шагом 5
const HOUR_OPTIONS = Array.from({ length: 11 }, (_, i) => i + 9).map(h => ({ value: h, label: String(h).padStart(2, '0') }));
const MINUTE_OPTIONS = Array.from({ length: 12 }, (_, i) => i * 5).map(m => ({ value: m, label: String(m).padStart(2, '0') }));

/** Визит: дата, время, основной сотрудник и примечание */
export const ScheduleFields: React.FC<Props> = ({ data, errors, onChange, hideServiceman = false, reschedule }) => {
  // В облегчённом режиме (после тревожной кнопки) сотрудников нет
  const withStaff = hasStaffAndCash(useAuthStore(s => s.user));
  const { data: servicemen = EMPTY_SERVICEMEN } = useServicemen();
  const employeeOptions = servicemen.filter(s => s.isPerformer && !s.isDismissed).map(toServicemanOption);
  const [hour, minute] = data.time ? data.time.split(':') : [];

  return (
    <Block title="Визит">
      <Fields>
        <Field label="Дата" required error={errors.date}>
          <DatePicker
            value={data.date ? dayjs(data.date) : null}
            onChange={d => onChange({ date: d?.toISOString() || '' })}
            format="DD.MM.YYYY"
          />
        </Field>
        <Field label="Время" required error={errors.time}>
          <div className={styles.time}>
            <Select
              value={hour !== undefined ? Number(hour) : undefined}
              onChange={h => onChange({ time: `${String(h).padStart(2, '0')}:${minute ?? '00'}` })}
              placeholder="ЧЧ"
              aria-label="Часы"
              options={HOUR_OPTIONS}
            />
            <Select
              value={minute !== undefined ? Number(minute) : undefined}
              onChange={m => onChange({ time: `${hour ?? '09'}:${String(m).padStart(2, '0')}` })}
              placeholder="ММ"
              aria-label="Минуты"
              options={MINUTE_OPTIONS}
            />
          </div>
        </Field>
        {withStaff && !hideServiceman && (
          <Field label="Сотрудник" wide>
            <Select
              value={data.serviceman || undefined}
              onChange={(v?: string) => onChange({
                serviceman: v ?? '', services: withMainServiceman(data.services, data.serviceman, v ?? ''),
              })}
              placeholder="Выберите сотрудника"
              allowClear
              options={employeeOptions}
              optionRender={renderServicemanOption}
              labelRender={servicemanLabelRender(employeeOptions)}
            />
          </Field>
        )}
      </Fields>
      {reschedule && (
        <Checkbox
          className={styles.sms}
          checked={reschedule.notify}
          onChange={e => reschedule.onChange(e.target.checked)}
        >
          Отправить клиенту SMS о переносе
        </Checkbox>
      )}
      <Input.TextArea
        className={styles.notes}
        value={data.clientNotes}
        onChange={e => onChange({ clientNotes: e.target.value })}
        autoSize={{ minRows: 1, maxRows: 8 }}
        placeholder="Примечание к записи — только для вас, в документы не попадёт"
        aria-label="Примечание к записи"
      />
    </Block>
  );
};

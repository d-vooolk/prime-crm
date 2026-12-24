import React, { useState } from 'react';
import { Button, Checkbox, Tag } from 'antd';
import type { Dayjs } from 'dayjs';
import { bookingApi } from '@/api/booking.api';
import { useBookingSettings, useInvalidateBooking } from '@/hooks/useBooking';
import { useNotify } from '@/hooks/useNotify';
import { DatePicker } from '@/components/Shared/DatePicker';
import { actualClosedDays, closedDayLabel, closedDayValue } from '../closedDays.utils';
import styles from './ClosedDays.module.scss';

/** Праздники и другие нерабочие дни: на них бот не записывает. Суббота и воскресенье — и так выходные */
export const ClosedDays: React.FC = () => {
  const notify = useNotify();
  const invalidate = useInvalidateBooking();
  const { data: settings } = useBookingSettings();
  const [date, setDate] = useState<Dayjs | null>(null);
  const [yearly, setYearly] = useState(false);
  const [saving, setSaving] = useState(false);
  if (!settings) return null;
  const days = actualClosedDays(settings.closedDays);

  const save = async (next: string[]) => {
    setSaving(true);
    try {
      await bookingApi.updateSettings({ closedDays: next });
      await invalidate();
      setDate(null);
    } catch (e) {
      notify.error(e, 'Не удалось сохранить нерабочие дни');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.block}>
      <div className={styles.title}>Нерабочие дни</div>
      <div className={styles.hint}>
        Бот на них не записывает. Без года — каждый год. Радуницу и переносы выходных добавляйте отдельно
      </div>
      <div className={styles.days}>
        {days.map(d => (
          <Tag
            key={d}
            closable={!saving}
            onClose={e => { e.preventDefault(); void save(days.filter(x => x !== d)); }}
          >
            {closedDayLabel(d)}
          </Tag>
        ))}
        {!days.length && <span className={styles.hint}>Не заданы</span>}
      </div>
      <div className={styles.add}>
        <DatePicker value={date} onChange={setDate} format="DD.MM.YYYY" />
        <Checkbox checked={yearly} onChange={e => setYearly(e.target.checked)}>Каждый год</Checkbox>
        <Button disabled={!date} loading={saving} onClick={() => date && save([...new Set([...days, closedDayValue(date, yearly)])])}>
          Добавить
        </Button>
      </div>
    </div>
  );
};

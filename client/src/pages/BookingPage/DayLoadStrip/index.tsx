import React, { useEffect, useState } from 'react';
import { Button, InputNumber, Spin } from 'antd';
import cn from 'classnames';
import dayjs from 'dayjs';
import { bookingApi } from '@/api/booking.api';
import { useBookingSettings, useDayLoads, useInvalidateBooking } from '@/hooks/useBooking';
import { useNotify } from '@/hooks/useNotify';
import { formatPrice } from '@/utils/formatters';
import { ClosedDays } from '../ClosedDays';
import styles from './DayLoadStrip.module.scss';

const DAYS = 14;

/**
 * Загрузка ближайших двух недель: сумма работ записей и ждущих предложений против лимита дня.
 * По ней бот решает, можно ли записать клиента на день. Лимит правится здесь же
 */
export const DayLoadStrip: React.FC = () => {
  const notify = useNotify();
  const invalidate = useInvalidateBooking();
  const { data: days = [], isLoading } = useDayLoads(DAYS);
  const { data: settings } = useBookingSettings();
  const [limit, setLimit] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settings) setLimit(settings.dailyLimit);
  }, [settings]);

  const saveLimit = async () => {
    if (!limit || limit <= 0) return;
    setSaving(true);
    try {
      await bookingApi.updateSettings({ dailyLimit: limit });
      notify.toast.success('Лимит дня сохранён');
      await invalidate();
    } catch (e) {
      notify.error(e, 'Не удалось сохранить лимит');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.block}>
      <div className={styles.head}>
        <h2 className={styles.title}>Загрузка дней</h2>
        <div className={styles.limit}>
          <span className={styles.limitLabel}>Лимит дня</span>
          <InputNumber
            value={limit}
            onChange={setLimit}
            min={1}
            step={100}
            addonAfter="р."
            className={styles.limitInput}
          />
          <Button onClick={saveLimit} loading={saving} disabled={!limit || limit === settings?.dailyLimit}>
            Сохранить
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className={styles.loader}><Spin size="small" /></div>
      ) : (
        <div className={styles.days}>
          {days.map(day => {
            const d = dayjs(day.date);
            const share = day.limit > 0 ? Math.min(1, day.load / day.limit) : 0;
            return (
              <div
                key={day.date}
                className={cn(styles.day, { [styles.weekend]: day.closed || d.day() === 0 || d.day() === 6 })}
                title={`Занято ${formatPrice(day.load)} из ${formatPrice(day.limit)}`}
              >
                <span className={styles.weekday}>{d.format('dd')}</span>
                <span className={styles.date}>{d.format('D.MM')}</span>
                <span className={styles.bar}>
                  <span
                    className={cn(styles.fill, { [styles.fillHigh]: share >= 0.8, [styles.fillFull]: share >= 1 })}
                    style={{ '--share': share } as React.CSSProperties}
                  />
                </span>
                <span className={styles.free}>{day.closed ? 'выходной' : day.free > 0 ? formatPrice(day.free) : 'занят'}</span>
              </div>
            );
          })}
        </div>
      )}
      <ClosedDays />
    </section>
  );
};

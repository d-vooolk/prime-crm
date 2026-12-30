import React from 'react';
import dayjs from 'dayjs';
import { formatPrice } from '@/utils/formatters';
import type { YearGoal } from '../gamification';
import { NeonRing } from '../NeonRing';
import styles from './YearRecord.module.scss';

const monthTitle = (year: number, month: number) => dayjs(new Date(year, month - 1, 1)).format('MMMM YYYY');

/** Верх дашборда: выручка текущего месяца против того же месяца прошлого года (нет данных — прошлого месяца) */
export const YearRecord: React.FC<{ goal: YearGoal }> = ({ goal }) => {
  const { current, target, kind } = goal;
  const beaten = current > target.value;
  const title = kind === 'year' ? 'Рекорд прошлого года' : 'Прошлый месяц';

  return (
    <section className={styles.card}>
      <div className={styles.ring}>
        {/* Вниз, а не к ближайшему: 100% — только когда цель достигнута */}
        <NeonRing value={current / target.value} tone="lime">
          <span className={styles.percent}>{Math.floor((current / target.value) * 100)}%</span>
        </NeonRing>
      </div>
      <div className={styles.info}>
        <div className={styles.kicker}>Цель месяца</div>
        <h3 className={styles.title}>
          {beaten ? `${title} побит!` : title}
        </h3>
        <dl className={styles.numbers}>
          <div>
            <dt>{monthTitle(goal.year, goal.month)}</dt>
            <dd className={styles.current}>{formatPrice(current)}</dd>
          </div>
          <div>
            <dt>{monthTitle(target.year, target.month)}</dt>
            <dd>{formatPrice(target.value)}</dd>
          </div>
          <div>
            <dt>{beaten ? 'Сверх цели' : 'Осталось'}</dt>
            <dd>{formatPrice(Math.abs(target.value - current))}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
};

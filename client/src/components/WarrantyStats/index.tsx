import React from 'react';
import cn from 'classnames';
import dayjs from 'dayjs';
import { Skeleton } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { accountingApi, WarrantyMonth } from '@/api/accounting.api';
import styles from './WarrantyStats.module.scss';

interface Props {
  servicemanName: string;
}

/** Годы от нового к старому, внутри — месяцы по порядку */
const byYear = (months: WarrantyMonth[]) => {
  const years = new Map<number, WarrantyMonth[]>();
  for (const m of months) years.set(m.year, [...(years.get(m.year) ?? []), m]);
  return [...years].sort(([a], [b]) => b - a);
};

/** Гарантии, которые сотрудник делал за своими работами: по месяцам за всё время */
export const WarrantyStats: React.FC<Props> = ({ servicemanName }) => {
  const { data, isPending, isError } = useQuery({
    queryKey: ['serviceman-warranties', servicemanName],
    queryFn: () => accountingApi.getServicemanWarranties(servicemanName),
  });

  const renderBody = () => {
    if (isPending) return <Skeleton active title={false} paragraph={{ rows: 2 }} />;
    if (isError) return <div className={styles.muted}>Не удалось загрузить гарантии</div>;
    if (data.total === 0) return <div className={styles.muted}>Гарантийных возвратов не было</div>;
    return byYear(data.months).map(([year, months]) => (
      <div key={year} className={styles.year}>
        <div className={styles.yearHead}>
          <span>{year}</span>
          <span>{months.reduce((s, m) => s + m.count, 0)}</span>
        </div>
        <div className={styles.months}>
          {months.map(m => (
            <div key={m.month} className={cn(styles.month, { [styles.has]: m.count > 0 })}>
              <span className={styles.monthName}>{dayjs(new Date(m.year, m.month - 1, 1)).format('MMM')}</span>
              <span className={styles.count}>{m.count}</span>
            </div>
          ))}
        </div>
      </div>
    ));
  };

  return (
    <section className={styles.block}>
      <div className={styles.head}>
        <h3 className={styles.title}>Гарантии</h3>
        {!!data?.total && <span className={styles.total}>всего {data.total}</span>}
      </div>
      {renderBody()}
    </section>
  );
};

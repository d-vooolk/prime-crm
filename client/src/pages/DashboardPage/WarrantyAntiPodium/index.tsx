import React, { useState } from 'react';
import { Select } from 'antd';
import { FrownOutlined } from '@ant-design/icons';
import type { WarrantyPeriod } from '@/api/accounting.api';
import { plural } from '@/utils/formatters';
import { useWarrantyAntiLeaders } from '../hooks';
import { Podium } from '../Podium';
import styles from './WarrantyAntiPodium.module.scss';

const PERIOD_OPTIONS: { value: WarrantyPeriod; label: string }[] = [
  { value: 'month', label: 'Этот месяц' },
  { value: 'prevMonth', label: 'Прошлый месяц' },
  { value: 'quarter', label: 'Квартал' },
  { value: 'year', label: 'Год' },
  { value: 'all', label: 'За всё время' },
];

/** Антирейтинг: к кому чаще возвращались по гарантии — видят все роли, как и лидеров */
export const WarrantyAntiPodium: React.FC = () => {
  const [period, setPeriod] = useState<WarrantyPeriod>('month');
  const { data, isPending, isError } = useWarrantyAntiLeaders(period);
  const message = isError
    ? 'Не удалось загрузить гарантии'
    : data?.length === 0 ? 'Гарантийных возвратов за период нет' : undefined;

  return (
    <Podium
      anti
      title="Антирейтинг · гарантии"
      extra={<Select className={styles.period} value={period} onChange={setPeriod} options={PERIOD_OPTIONS} />}
      icon={<FrownOutlined />}
      loading={isPending}
      message={message}
      people={(data ?? []).map(l => ({
        name: l.name,
        place: l.place,
        result: <b>{l.count} {plural(l.count, ['гарантия', 'гарантии', 'гарантий'])}</b>,
      }))}
    />
  );
};

import React from 'react';
import { CrownOutlined } from '@ant-design/icons';
import { formatPrice, plural } from '@/utils/formatters';
import { effectiveSalaryMonth } from '@/utils/salary';
import { useLeaders } from '../hooks';
import { Podium } from '../Podium';

/** Пьедестал лидеров расчётного периода (по заработку) — видят все роли */
export const LeadersPodium: React.FC = () => {
  const { data: leaders = [], isPending } = useLeaders();
  const period = effectiveSalaryMonth().format('MMMM YYYY');

  return (
    <Podium
      title="Лидеры периода"
      extra={period.charAt(0).toUpperCase() + period.slice(1)}
      icon={<CrownOutlined />}
      loading={isPending}
      people={leaders.map(l => ({
        name: l.name,
        place: l.place,
        result: (
          <>
            {l.earnings != null && <b>{formatPrice(l.earnings)}</b>}
            <span>{l.recordCount} {plural(l.recordCount, ['машина', 'машины', 'машин'])}</span>
          </>
        ),
      }))}
    />
  );
};

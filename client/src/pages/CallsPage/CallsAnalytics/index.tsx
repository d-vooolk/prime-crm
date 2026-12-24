import React, { useState } from 'react';
import { Empty, Spin, Table } from 'antd';
import dayjs, { Dayjs } from 'dayjs';
import { DatePicker } from '@/components/Shared/DatePicker';
import { LoadError } from '@/components/Shared/LoadError';
import { useCallsAnalytics } from '@/hooks/useTelephony';
import { formatCallDuration } from '@/utils/calls';
import page from '../CallsPage.module.scss';
import { CallsBarChart } from './CallsBarChart';
import styles from './CallsAnalytics.module.scss';

const ISO = 'YYYY-MM-DD';
const percent = (part: number, all: number) => (all ? `${Math.round((part / all) * 100)}%` : '—');

export const CallsAnalytics: React.FC = () => {
  const [period, setPeriod] = useState<[Dayjs, Dayjs]>(() => [dayjs().subtract(29, 'day'), dayjs()]);
  const [from, to] = period.map(d => d.format(ISO));
  const { data, isError, error, refetch } = useCallsAnalytics(from, to);

  const picker = (
    <div className={page.filters}>
      <DatePicker.RangePicker
        value={period}
        allowClear={false}
        format="DD.MM.YYYY"
        onChange={v => { if (v?.[0] && v[1]) setPeriod([v[0], v[1]]); }}
        presets={[
          { label: 'Сегодня', value: [dayjs(), dayjs()] },
          { label: '7 дней', value: [dayjs().subtract(6, 'day'), dayjs()] },
          { label: '30 дней', value: [dayjs().subtract(29, 'day'), dayjs()] },
          { label: 'Этот месяц', value: [dayjs().startOf('month'), dayjs()] },
        ]}
      />
    </div>
  );

  if (isError) return <>{picker}<LoadError title="Не удалось загрузить аналитику" error={error} onRetry={() => refetch()} /></>;
  if (!data) return <>{picker}<div className={page.loader}><Spin /></div></>;
  if (!data.incoming && !data.outgoing) return <>{picker}<Empty className={page.empty} description="За этот период звонков нет" /></>;

  // Дни без звонков тоже нужны: иначе график «склеивает» выходные
  const byDate = new Map(data.byDay.map(d => [d.date, d]));
  const days = Array.from({ length: Math.min(period[1].diff(period[0], 'day') + 1, 400) }, (_, i) => {
    const date = period[0].add(i, 'day');
    const d = byDate.get(date.format(ISO));
    return { label: date.format('DD.MM'), answered: d?.answered ?? 0, missed: d?.missed ?? 0 };
  });
  const busy = data.byHour.filter(h => h.answered + h.missed > 0).map(h => h.hour);
  const hours = data.byHour
    .filter(h => h.hour >= Math.min(9, ...busy) && h.hour <= Math.max(19, ...busy))
    .map(h => ({ label: `${h.hour}:00`, answered: h.answered, missed: h.missed }));

  const tiles = [
    { label: 'Входящие', value: data.incoming, hint: `принято ${percent(data.answered, data.incoming)}` },
    { label: 'Пропущенные', value: data.missed, hint: percent(data.missed, data.incoming) },
    { label: 'Исходящие', value: data.outgoing, hint: `дозвонились ${percent(data.outgoingAnswered, data.outgoing)}` },
    { label: 'Записались', value: data.conversion.booked, hint: `из ${data.conversion.callers} позвонивших, за неделю после звонка` },
    { label: 'Ждут ответа', value: formatCallDuration(data.avgWaitSec), hint: 'в среднем' },
    { label: 'Разговор', value: formatCallDuration(data.avgTalkSec), hint: 'в среднем' },
    ...(data.avgRating !== null ? [{ label: 'Оценка', value: data.avgRating, hint: 'клиентов, в среднем' }] : []),
  ];

  return (
    <>
      {picker}
      <div className={styles.tiles}>
        {tiles.map(t => (
          <div key={t.label} className={styles.tile}>
            <div className={styles.tileLabel}>{t.label}</div>
            <div className={styles.tileValue}>{t.value}</div>
            <div className={styles.tileLabel}>{t.hint}</div>
          </div>
        ))}
      </div>
      <div className={styles.charts}>
        <CallsBarChart title="По дням" data={days} />
        <CallsBarChart title="По часам" data={hours} />
      </div>
      <div className={styles.charts}>
        <section className={styles.panel}>
          <h2 className={styles.subtitle}>Сотрудники</h2>
          <Table
            size="small" rowKey="login" pagination={false} scroll={{ x: true }} dataSource={data.byStaff}
            columns={[
              { title: 'Кто', dataIndex: 'name' },
              { title: 'Принял', dataIndex: 'incoming' },
              { title: 'Позвонил', dataIndex: 'outgoing' },
              { title: 'Говорил', dataIndex: 'talkSec', render: formatCallDuration },
              { title: 'Оценка', dataIndex: 'avgRating', render: (v: number | null) => v ?? '—' },
            ]}
          />
        </section>
        <section className={styles.panel}>
          <h2 className={styles.subtitle}>Номера</h2>
          <Table
            size="small" rowKey="number" pagination={false} scroll={{ x: true }} dataSource={data.byNumber}
            columns={[
              { title: 'Номер', dataIndex: 'name' },
              { title: 'Принято', dataIndex: 'answered' },
              { title: 'Пропущено', dataIndex: 'missed' },
            ]}
          />
        </section>
      </div>
    </>
  );
};

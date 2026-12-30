import React, { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Alert, Button, Grid, Segmented, Select } from 'antd';
import { CheckCircleOutlined, DollarOutlined, ThunderboltOutlined, ToolOutlined, TrophyOutlined } from '@ant-design/icons';
import { Period } from '@/api/analytics.api';
import { MonthlyRecordCountItem, MonthlyRevenueItem } from '@/api/accounting.api';
import { formatPrice } from '@/utils/formatters';
import { useDashboardData, useWarrantySummary } from '../hooks';
import { AvgCheckItem, buildAvgCheckData, formatThousands, overallAvgCheck } from '../utils';
import { monthGoal, MonthPoint, yearGoal } from '../gamification';
import { ChartTooltip } from '../ChartTooltip';
import { MonthlyLineChart } from '../MonthlyLineChart';
import { KpiTile } from '../KpiTile';
import { TopServicesDonut } from '../TopServicesDonut';
import { YearRecord } from '../YearRecord';
import styles from './MainTab.module.scss';

const { useBreakpoint } = Grid;

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 'day', label: 'Сегодня' },
  { value: 'week', label: 'Неделя' },
  { value: 'month', label: 'Месяц' },
  { value: 'quarter', label: 'Квартал' },
  { value: 'year', label: 'Год' },
];

interface Props {
  canSeeRevenue: boolean;
  canSeeAvgCard: boolean;
  canSeeMonthGoal: boolean;
}

interface PanelProps {
  kicker: string;
  title: string;
  className?: string;
  children: React.ReactNode;
}

/** Карточка графика: салатовая метка раздела и заголовок, как на странице записи */
const Panel: React.FC<PanelProps> = ({ kicker, title, className, children }) => (
  <section className={`${styles.panel} ${className ?? ''}`}>
    <div className={styles.panelKicker}>{kicker}</div>
    <h3 className={styles.panelTitle}>{title}</h3>
    {children}
  </section>
);

const toPoints = <T extends { year: number; month: number }>(items: T[], value: (item: T) => number): MonthPoint[] =>
  items.map(i => ({ year: i.year, month: i.month, value: value(i) }));

/** Вкладка «Основные показатели»: плитки за период, неоновые графики и топ услуг */
export const MainTab: React.FC<Props> = ({ canSeeRevenue, canSeeAvgCard, canSeeMonthGoal }) => {
  const screens = useBreakpoint();
  const [period, setPeriod] = useState<Period>('month');
  const { summary, topServices, monthlyRevenue, monthlyRecordCount, loading, error, reload } = useDashboardData(period);

  const warranties = useWarrantySummary(period);

  const avgCheckData = useMemo(() => buildAvgCheckData(monthlyRevenue, monthlyRecordCount), [monthlyRevenue, monthlyRecordCount]);
  const overallAvg = useMemo(() => overallAvgCheck(avgCheckData), [avgCheckData]);

  // Текущий месяц против прошлого и рекордного
  const goals = useMemo(() => {
    const now = dayjs();
    const year = now.year();
    const month = now.month() + 1;
    return {
      records: monthGoal(toPoints<MonthlyRecordCountItem>(monthlyRecordCount, i => i.count), year, month),
      revenue: canSeeRevenue ? monthGoal(toPoints<MonthlyRevenueItem>(monthlyRevenue, i => i.amount), year, month) : null,
      yearRecord: canSeeMonthGoal ? yearGoal(toPoints<MonthlyRevenueItem>(monthlyRevenue, i => i.amount), year, month) : null,
    };
  }, [monthlyRecordCount, monthlyRevenue, canSeeRevenue, canSeeMonthGoal]);

  // Изменение к прошлому месяцу имеет смысл только для периода «Месяц»
  const monthDelta = (goal: { deltaPct: number | null } | null) => (period === 'month' ? goal?.deltaPct ?? null : null);
  const avgGoal = useMemo(() => {
    const now = dayjs();
    // Ряд среднего чека построен по ряду выручки — индексы совпадают
    const points = monthlyRevenue.map((r, i) => ({ year: r.year, month: r.month, value: avgCheckData[i]?.avg ?? 0 }));
    return monthGoal(points, now.year(), now.month() + 1);
  }, [avgCheckData, monthlyRevenue]);

  return (
    <div className={styles.tabContent}>
      {goals.yearRecord && <YearRecord goal={goals.yearRecord} />}

      <div className={styles.tabHeader}>
        {screens.md ? (
          <Segmented<Period> value={period} onChange={setPeriod} options={PERIOD_OPTIONS} />
        ) : (
          <Select value={period} onChange={setPeriod} options={PERIOD_OPTIONS} className={styles.periodSelect} />
        )}
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          message="Не удалось загрузить часть показателей"
          description={error}
          action={<Button size="small" onClick={reload}>Повторить</Button>}
        />
      )}

      <div className={canSeeAvgCard ? styles.tiles5 : styles.tiles4}>
        <KpiTile
          tone="cyan"
          icon={<CheckCircleOutlined />}
          label="Закрытых сделок"
          value={summary?.closedCount ?? 0}
          deltaPct={monthDelta(goals.records)}
          spark={monthlyRecordCount.map(m => m.count)}
          loading={loading}
        />
        <KpiTile
          tone="lime"
          icon={<DollarOutlined />}
          label="Выручка"
          value={formatPrice(summary?.totalRevenue ?? 0)}
          deltaPct={monthDelta(goals.revenue)}
          goal={goals.revenue}
          spark={canSeeRevenue ? monthlyRevenue.map(m => m.amount) : undefined}
          loading={loading}
        />
        <KpiTile
          tone="amber"
          icon={<ThunderboltOutlined />}
          label="Средний чек"
          value={formatPrice(summary?.closedCount ? summary.totalRevenue / summary.closedCount : 0)}
          deltaPct={canSeeRevenue ? monthDelta(avgGoal) : null}
          spark={canSeeRevenue ? avgCheckData.map(m => m.avg) : undefined}
          loading={loading}
        />
        {canSeeAvgCard && (
          <KpiTile
            tone="violet"
            icon={<TrophyOutlined />}
            label="Ср. чек за всё время"
            value={formatPrice(overallAvg)}
            loading={loading}
          />
        )}
        <KpiTile
          tone="pink"
          icon={<ToolOutlined />}
          label="Гарантии"
          value={warranties.data?.count ?? '—'}
          spark={warranties.data?.months.map(m => m.count)}
          loading={warranties.isPending}
        />
      </div>

      <div className={canSeeRevenue ? styles.chartsMain : styles.chartsSingle}>
        {canSeeRevenue && (
          <Panel kicker="Динамика" title="Выручка по месяцам" className={styles.revenuePanel}>
            <MonthlyLineChart<MonthlyRevenueItem>
              data={monthlyRevenue}
              hasData={monthlyRevenue.length > 1}
              xKey="labelShort"
              yKey="amount"
              tone="lime"
              height={screens.md ? 300 : 220}
              yWidth={44}
              yTickFormatter={formatThousands}
              renderTooltip={item => (
                <ChartTooltip label={item.label} name="Выручка" tone="lime" value={formatPrice(item.amount)} />
              )}
            />
          </Panel>
        )}
        <Panel kicker="За период" title="Топ услуг">
          <TopServicesDonut items={topServices} />
        </Panel>
      </div>

      {canSeeRevenue && (
        <div className={styles.chartsPair}>
          <Panel kicker="Загрузка" title="Записей по месяцам">
            <MonthlyLineChart<MonthlyRecordCountItem>
              data={monthlyRecordCount}
              hasData={monthlyRecordCount.length > 1}
              xKey="labelShort"
              yKey="count"
              tone="cyan"
              height={200}
              yWidth={32}
              renderTooltip={item => (
                <ChartTooltip label={item.label} name="Записей" tone="cyan" value={item.count} />
              )}
            />
          </Panel>
          <Panel kicker="Качество" title="Средний чек по месяцам">
            <MonthlyLineChart<AvgCheckItem>
              data={avgCheckData}
              hasData={avgCheckData.filter(r => r.avg > 0).length > 1}
              xKey="labelShort"
              yKey="avg"
              tone="amber"
              height={200}
              yWidth={44}
              yTickFormatter={formatThousands}
              renderTooltip={item => (
                <ChartTooltip
                  label={item.label}
                  name="Средний чек"
                  tone="amber"
                  value={item.avg > 0 ? formatPrice(item.avg) : '—'}
                />
              )}
            />
          </Panel>
        </div>
      )}
    </div>
  );
};

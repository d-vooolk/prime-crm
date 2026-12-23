import React from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChartColors } from '@/pages/DashboardPage/useChartColors';
import { chartTooltipTrigger } from '@/utils/chartTooltip';
import styles from './CallsAnalytics.module.scss';

interface Point { label: string; answered: number; missed: number }

/** Принятые и пропущенные столбиком: по дням и по часам */
export const CallsBarChart: React.FC<{ title: string; data: Point[] }> = ({ title, data }) => {
  const colors = useChartColors();
  const tick = { fontSize: 11, fill: colors.axis };
  return (
    <section className={styles.panel}>
      <div className={styles.chartHead}>
        <h2 className={styles.subtitle}>{title}</h2>
        <span className={styles.legend}><i className={styles.dotAnswered} />Принятые</span>
        <span className={styles.legend}><i className={styles.dotMissed} />Пропущенные</span>
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={colors.grid} />
          <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} minTickGap={12} />
          <YAxis tick={tick} width={32} allowDecimals={false} axisLine={false} tickLine={false} />
          <Tooltip
            trigger={chartTooltipTrigger}
            cursor={{ fill: colors.grid }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as Point | undefined;
              if (!active || !p) return null;
              return (
                <div className={styles.tooltip}>
                  <strong>{p.label}</strong>
                  <span><i className={styles.dotAnswered} />Принятые: {p.answered}</span>
                  <span><i className={styles.dotMissed} />Пропущенные: {p.missed}</span>
                </div>
              );
            }}
          />
          {/* Обводка цветом фона — зазор между частями столбика */}
          <Bar dataKey="answered" stackId="calls" fill={colors.cyan} stroke="var(--color-surface)" strokeWidth={1} maxBarSize={24} />
          <Bar dataKey="missed" stackId="calls" fill={colors.pink} stroke="var(--color-surface)" strokeWidth={1} maxBarSize={24} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </section>
  );
};

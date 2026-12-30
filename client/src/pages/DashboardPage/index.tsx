import React from 'react';
import { Tabs } from 'antd';
import { useAuthStore } from '@/store/authStore';
import { canSeeAvgCard, canSeeExpenses, canSeeMonthGoal, canSeeRevenue, isEmployee } from '@/utils/roles';
import { MainTab } from './MainTab';
import { EmployeesTab } from './EmployeesTab';
import { ExpensesTab } from './ExpensesTab';
import { SourcesTab } from './SourcesTab';
import styles from './DashboardPage.module.scss';

export const DashboardPage: React.FC = () => {
  const { user } = useAuthStore();

  // Сотруднику — только пьедестал, своя карточка с зарплатой и своя упущенная прибыль
  if (isEmployee(user)) {
    return (
      <div className={styles.page}>
        <div className={styles.header}>
          <div className={styles.kicker}>Prime Auto · мои показатели</div>
          <h1 className={styles.title}>Дашборд</h1>
        </div>
        <EmployeesTab onlyName={user?.name} />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div className={styles.kicker}>Prime Auto · аналитика</div>
        <h1 className={styles.title}>Дашборд</h1>
      </div>

      <Tabs
        className={styles.tabs}
        items={[
          {
            key: 'main',
            label: 'Основные показатели',
            children: (
              <MainTab
                canSeeRevenue={canSeeRevenue(user)}
                canSeeAvgCard={canSeeAvgCard(user)}
                canSeeMonthGoal={canSeeMonthGoal(user)}
              />
            ),
          },
          {
            key: 'employees',
            label: 'Сотрудники',
            children: <EmployeesTab />,
          },
          {
            key: 'sources',
            label: 'Каналы привлечения',
            children: <SourcesTab canSeeRevenue={canSeeRevenue(user)} />,
          },
          // Аналитика расходов — только создателю
          ...(canSeeExpenses(user) ? [{
            key: 'expenses',
            label: 'Расходы',
            children: <ExpensesTab />,
          }] : []),
        ]}
      />
    </div>
  );
};

import React from 'react';
import { Checkbox, Empty, Table, Tag } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import cn from 'classnames';
import { Serviceman } from '@/types';
import { ServicemanBadge } from '@/components/ServicemanBadge';
import { formatPrice } from '@/utils/formatters';
import { birthdayInfo, formatPhoneMask } from '../servicesPage.utils';
import styles from './ServicemanList.module.scss';

/** employees — активные сотрудники, dismissed — уволенные, receptionists — мастера приёмщики */
export type ServicemanListMode = 'employees' | 'dismissed' | 'receptionists';

interface Props {
  list: Serviceman[];
  mode: ServicemanListMode;
  isMobile: boolean;
  loading?: boolean;
  /** Нажатие на сотрудника — карточка (ServicemanCard); кнопок действий в списке нет */
  onOpen?: (row: Serviceman) => void;
  onSetDefault?: (id: string) => void;
}

/** Отметки в списке сотрудников: исполнитель работ, мастер приёмщик, скрыт из дашборда и зарплатного фонда */
const ServicemanFlags: React.FC<{ row: Serviceman }> = ({ row }) => (
  <>
    {row.isPerformer && <Tag color="purple" className={styles.tag}>Исполнитель</Tag>}
    {row.isReceptionist && <Tag color="cyan" className={styles.tag}>Приёмщик</Tag>}
    {row.isPerformer && row.showInDashboard === false && <Tag className={styles.tag}>Не в дашборде</Tag>}
    {row.inSalaryFund === false && <Tag className={styles.tag}>Не в зарплатном фонде</Tag>}
  </>
);

const emptyColumn = (key: string) => ({ title: '', key, width: 0, render: () => null });

/** Телефон для входа в списке; без него сотрудник не войдёт — отмечено красным */
const LoginPhone: React.FC<{ phone?: string | null }> = ({ phone }) => (phone
  ? <span className={styles.phone}>{formatPhoneMask(phone)}</span>
  : <span className={styles.noPhone}>нет телефона для входа</span>);

/**
 * Сотрудники таблицей, а на телефоне — списком карточек (таблица из четырёх столбцов там не читается).
 * Действия — в карточке сотрудника за «⋯», в списке их нет, чтобы не нажать случайно
 */
export const ServicemanList: React.FC<Props> = ({
  list, mode, isMobile, loading, onOpen, onSetDefault,
}) => {
  const isReceptionist = mode === 'receptionists';
  const isDismissedList = mode === 'dismissed';
  const emptyText = isReceptionist ? 'Нет мастеров приёмщиков' : 'Нет сотрудников';

  const defaultCheckbox = (row: Serviceman, label?: React.ReactNode) => (
    <Checkbox
      checked={row.isDefault}
      onChange={() => { if (!row.isDefault) onSetDefault?.(row.id); }}
    >
      {label}
    </Checkbox>
  );

  if (isMobile) {
    if (list.length === 0) return <Empty description={emptyText} />;
    return (
      <div className={styles.mobileList}>
        {list.map(row => {
          const bd = birthdayInfo(row.birthday);
          return (
            <div
              key={row.id}
              className={cn(styles.mobileCard, { [styles.mobileCardDimmed]: isDismissedList, [styles.clickable]: !!onOpen })}
              onClick={onOpen ? () => onOpen(row) : undefined}
            >
              <div className={styles.mobileCardTop}>
                <div className={styles.mobileCardInfo}>
                  <div className={styles.mobileCardName}>
                    <ServicemanBadge badge={row.badge} />
                    <span>{row.name}</span>
                    {row.role && <Tag className={styles.tag}>{row.role}</Tag>}
                  </div>
                  {row.position && <div className={styles.mobileCardSub}>{row.position}</div>}
                  {!isReceptionist && <div className={styles.mobileCardSub}><LoginPhone phone={row.phone} /></div>}
                </div>
                {onOpen && <RightOutlined className={styles.chevron} />}
              </div>
              <div className={styles.mobileCardMeta}>
                {!isReceptionist && <ServicemanFlags row={row} />}
                {!isReceptionist && (row.baseSalary ?? 0) > 0 && (
                  <Tag color="blue" className={styles.tag}>оклад {formatPrice(row.baseSalary!)}</Tag>
                )}
                {!isReceptionist && row.profitPercent > 0 && (
                  <Tag color="green" className={styles.tag}>{row.profitPercent}% прибыли</Tag>
                )}
                {bd && (
                  <span className={bd.isToday ? styles.birthdayToday : styles.mobileCardSub}>
                    🎂 {bd.text}{bd.isToday && ' — сегодня!'}
                  </span>
                )}
                {isReceptionist && !isDismissedList
                  && defaultCheckbox(row, <span className={styles.mobileCardSub}>По умолчанию</span>)}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  const dash = <span className={styles.muted}>—</span>;

  const columns = [
    {
      title: 'ФИО',
      dataIndex: 'name',
      key: 'name',
      render: (name: string, row: Serviceman) => (
        <div>
          <div className={styles.nameRow}>
            <ServicemanBadge badge={row.badge} />
            <span className={styles.strong}>{name}</span>
            {row.role && <Tag className={styles.tag}>{row.role}</Tag>}
          </div>
          {row.position && <div className={styles.position}>{row.position}</div>}
          {!isReceptionist && <div className={styles.flags}><ServicemanFlags row={row} /></div>}
        </div>
      ),
    },
    !isReceptionist ? {
      title: 'Телефон для входа',
      key: 'phone',
      width: 200,
      render: (_: unknown, row: Serviceman) => <LoginPhone phone={row.phone} />,
    } : emptyColumn('emptyPhone'),
    !isReceptionist ? {
      title: 'Оклад',
      key: 'baseSalary',
      width: 110,
      render: (_: unknown, row: Serviceman) => ((row.baseSalary ?? 0) > 0 ? formatPrice(row.baseSalary!) : dash),
    } : emptyColumn('emptySalary'),
    !isReceptionist ? {
      title: '% прибыли',
      key: 'profitPercent',
      width: 110,
      render: (_: unknown, row: Serviceman) => (row.profitPercent > 0 ? <Tag color="green">{row.profitPercent}%</Tag> : dash),
    } : emptyColumn('emptyProfit'),
    {
      title: 'День рождения',
      key: 'birthday',
      width: 130,
      render: (_: unknown, row: Serviceman) => {
        const bd = birthdayInfo(row.birthday);
        if (!bd) return dash;
        return (
          <span className={bd.isToday ? styles.birthdayTodayCell : undefined}>
            {bd.text}
            {bd.isToday && ' (сегодня!)'}
          </span>
        );
      },
    },
    isReceptionist && !isDismissedList ? {
      title: 'По умолчанию',
      key: 'default',
      width: 130,
      render: (_: unknown, row: Serviceman) => defaultCheckbox(row),
    } : emptyColumn('empty'),
    onOpen ? {
      title: '', key: 'open', width: 40,
      render: () => <RightOutlined className={styles.chevron} />,
    } : emptyColumn('emptyOpen'),
  ];

  return (
    <Table
      dataSource={list}
      rowKey="id"
      size="middle"
      pagination={false}
      loading={loading}
      columns={columns}
      locale={{ emptyText }}
      rowClassName={() => cn({ 'ant-table-row-dimmed': isDismissedList, [styles.clickable]: !!onOpen })}
      onRow={onOpen ? row => ({ onClick: () => onOpen(row) }) : undefined}
      scroll={isReceptionist ? { x: 'max-content' } : undefined}
    />
  );
};

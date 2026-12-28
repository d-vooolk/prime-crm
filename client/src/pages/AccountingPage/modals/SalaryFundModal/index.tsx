import React from 'react';
import { Modal, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { SalaryFund, SalaryFundRow } from '@/api/accounting.api';
import { formatMoney } from '@/utils/formatters';
import styles from './SalaryFundModal.module.scss';

interface Props {
  open: boolean;
  fund?: SalaryFund;
  loading: boolean;
  onClose: () => void;
}

/** Из чего сложилось начисленное; пустые части не показываем */
const breakdown = (r: SalaryFundRow) => [
  r.work ? `работы ${formatMoney(r.work)}` : '',
  r.baseSalary ? `оклад ${formatMoney(r.baseSalary)}` : '',
  r.bonus ? `премии +${formatMoney(r.bonus)}` : '',
  r.fine ? `штрафы −${formatMoney(r.fine)}` : '',
].filter(Boolean).join(' · ');

const columns: ColumnsType<SalaryFundRow> = [
  {
    title: 'Сотрудник',
    dataIndex: 'name',
    render: (name: string, r) => (
      <>
        <div className={styles.name}>{name}</div>
        <div className={styles.details}>{breakdown(r)}</div>
      </>
    ),
  },
  { title: 'Начислено', dataIndex: 'accrued', align: 'right', render: formatCell },
  { title: 'Выдано', dataIndex: 'paid', align: 'right', render: formatCell },
  {
    title: 'Осталось',
    dataIndex: 'remaining',
    align: 'right',
    render: (v: number, r) => (
      <>
        <b className={styles.sum}>{formatMoney(v)}</b>
        {r.paid > r.accrued && <div className={styles.overpaid}>переплата {formatMoney(r.paid - r.accrued)}</div>}
      </>
    ),
  },
];

function formatCell(v: number) {
  return <span className={styles.sum}>{formatMoney(v)}</span>;
}

/** Зарплатный фонд текущего периода по сотрудникам: начислено, выдано и сколько ещё выдать */
export const SalaryFundModal: React.FC<Props> = ({ open, fund, loading, onClose }) => (
  <Modal
    title={fund ? `Зарплатный фонд · ${dayjs(new Date(fund.year, fund.month - 1, 1)).format('MMMM YYYY')}` : 'Зарплатный фонд'}
    open={open}
    onCancel={onClose}
    footer={null}
    width={720}
    destroyOnHidden
  >
    <Table<SalaryFundRow>
      dataSource={fund?.employees ?? []}
      columns={columns}
      rowKey="name"
      size="small"
      pagination={false}
      loading={loading}
      scroll={{ x: 480 }}
      locale={{ emptyText: 'За период ещё ничего не начислено' }}
      summary={() => !!fund?.employees?.length && (
        <Table.Summary.Row className={styles.total}>
          <Table.Summary.Cell index={0}>Итого</Table.Summary.Cell>
          <Table.Summary.Cell index={1} align="right">{formatCell(fund.accrued)}</Table.Summary.Cell>
          <Table.Summary.Cell index={2} align="right">{formatCell(fund.paid)}</Table.Summary.Cell>
          <Table.Summary.Cell index={3} align="right">{formatCell(fund.remaining)}</Table.Summary.Cell>
        </Table.Summary.Row>
      )}
    />
  </Modal>
);

import React from 'react';
import { Button, Select, Tag, Tooltip } from 'antd';
import cn from 'classnames';
import { TeamOutlined } from '@ant-design/icons';
import { formatPrice } from '@/utils/formatters';
import { SelectedService, ServiceRowContext } from '../../types';
import { hasSplit } from '../../calc';
import { renderServicemanOption, servicemanLabelRender } from '@/components/ServicemanBadge';
import { WarrantyServicemanSelect } from '@/components/WarrantyServicemanSelect';
import styles from './ItemServiceman.module.scss';
import { splitEntryName } from '@/utils/itemSide';

interface Props {
  row: SelectedService;
  ctx: ServiceRowContext;
}

/** Кнопка «разделить работу между сотрудниками» — рядом с названием услуги */
export const SplitButton: React.FC<Props> = ({ row, ctx }) => {
  if (!ctx.employeeOptions.length || row.isProduct) return null;
  return (
    <Tooltip title="Разделить между сотрудниками">
      <Button
        type="text"
        size="small"
        className={styles.iconButton}
        icon={<TeamOutlined className={cn(styles.splitIcon, { [styles.splitIconActive]: !!row.servicemanSplit?.length })} />}
        onClick={() => ctx.openSplit(row)}
      />
    </Tooltip>
  );
};

/**
 * Выбор сотрудника по услуге. Пока сотрудник не выбран явно, показываем
 * основного мастера записи с первого шага — он и попадёт в закрытие сделки.
 */
export const PerformerSelect: React.FC<Props & { invalid?: boolean }> = ({ row, ctx, invalid }) => {
  if (row.isProduct) {
    return <Tag color="orange" className={styles.tag}>Товар</Tag>;
  }
  if (hasSplit(row)) {
    const split = row.servicemanSplit!;
    return (
      <div className={styles.split}>
        <Tooltip title={split.map(e => `${splitEntryName(e)}: ${formatPrice(e.amount)}`).join(' / ')}>
          <Tag color="blue" className={cn(styles.tag, styles.clickable)} onClick={() => ctx.openSplit(row)}>
            {split.map(splitEntryName).join(', ')}
          </Tag>
        </Tooltip>
        <Button type="text" size="small" className={styles.cancelSplit} onClick={() => ctx.cancelSplit(row.key)}>
          ✕
        </Button>
      </div>
    );
  }
  return (
    <Select
      size="small"
      className={styles.select}
      status={invalid ? 'error' : undefined}
      value={row.servicemanName || ctx.defaultServiceman || undefined}
      placeholder="Сотрудник"
      onChange={(v?: string) => ctx.update(row.key, { servicemanName: v ?? null, servicemanSplit: null })}
      options={ctx.employeeOptions}
      optionRender={renderServicemanOption}
      labelRender={servicemanLabelRender(ctx.employeeOptions)}
      optionFilterProp="label"
      showSearch
      popupMatchSelectWidth={false}
      allowClear
    />
  );
};

/** Под выбором сотрудника у гарантийной услуги — чья это гарантия */
export const ItemServiceman: React.FC<Props> = ({ row, ctx }) => (
  <>
    <PerformerSelect row={row} ctx={ctx} />
    {row.isWarranty && !row.isProduct && (
      <WarrantyServicemanSelect
        value={row.warrantyServiceman}
        defaultName={ctx.defaultServiceman || row.servicemanName || undefined}
        onChange={name => ctx.update(row.key, { warrantyServiceman: name })}
      />
    )}
  </>
);

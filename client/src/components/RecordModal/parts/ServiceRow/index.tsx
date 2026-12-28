import React, { useState } from 'react';
import { Button, InputNumber, Select, Tag } from 'antd';
import cn from 'classnames';
import { DeleteOutlined, DollarOutlined, DownOutlined } from '@ant-design/icons';
import { formatPrice } from '@/utils/formatters';
import { splitEntryName } from '@/utils/itemSide';
import type { RowErrors } from '../../deal';
import { SelectedService, ServiceRowContext } from '../../types';
import { groupThousands, hasSplit } from '../../calc';
import { PrepayTag } from '../PrepayTag';
import { SideSwitch } from '../SideSwitch';
import { ItemServiceman, PerformerSelect, SplitButton } from '../ItemServiceman';
import styles from './ServiceRow.module.scss';

interface Props {
  row: SelectedService;
  ctx: ServiceRowContext;
  errors: RowErrors;
}

/** Кто делает услугу. В записи — только если это не основной сотрудник, в окне сделки — всегда */
function performerNote(row: SelectedService, main: string, always: boolean): string | null {
  if (row.isProduct) return null;
  if (hasSplit(row)) return row.servicemanSplit!.map(splitEntryName).join(', ');
  if (always) return row.servicemanName || main || null;
  return row.servicemanName && row.servicemanName !== main ? row.servicemanName : null;
}

/** Услуга в записи: название, сторона и цена; количество, сотрудник и предоплата — по нажатию */
export const ServiceRow: React.FC<Props> = ({ row, ctx, errors }) => {
  const [open, setOpen] = useState(false);
  const performer = performerNote(row, ctx.defaultServiceman, !!ctx.profitOf);
  const profit = ctx.profitOf && !row.isProduct ? `прибыль ${formatPrice(ctx.profitOf(row))}` : null;
  const warrantyOwner = row.isWarranty && !row.isProduct
    ? row.warrantyServiceman || ctx.defaultServiceman || row.servicemanName : null;

  return (
    <div className={styles.row} data-invalid={errors.side || errors.equipment || undefined}>
      <div className={styles.main}>
        <button type="button" className={styles.toggle} aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <DownOutlined className={cn(styles.arrow, { [styles.arrowOpen]: open })} />
          <span className={styles.info}>
            <span className={styles.name}>{row.serviceName}</span>
            {(performer || warrantyOwner || profit) && (
              <span className={styles.meta}>
                {[performer, profit, warrantyOwner && `гарантия — ${warrantyOwner}`].filter(Boolean).join(' · ')}
              </span>
            )}
          </span>
        </button>
        <div className={styles.money}>
          {row.quantity > 1 && <span className={styles.quantity}>{row.quantity} ×</span>}
          <InputNumber
            min={0}
            value={row.price}
            onChange={v => ctx.update(row.key, { price: v || 0 })}
            className={styles.price}
            formatter={groupThousands}
            inputMode="decimal"
            controls={false}
            suffix="р."
            aria-label={`Цена: ${row.serviceName}`}
          />
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            aria-label={`Убрать: ${row.serviceName}`}
            onClick={() => ctx.remove(row.key)}
          />
        </div>
      </div>

      <div className={styles.below}>
        <SideSwitch row={row} ctx={ctx} />
        {row.hasEquipment && (
          <Select
            size="small"
            className={styles.equipment}
            placeholder="Выберите Bi-Led модуль..."
            status={errors.equipment ? 'error' : undefined}
            value={row.equipmentId || undefined}
            onChange={v => ctx.update(row.key, { equipmentId: v })}
            allowClear
            options={ctx.equipmentOptions}
            optionFilterProp="label"
            showSearch
            popupMatchSelectWidth={false}
          />
        )}
        {errors.performer && (
          <div className={styles.missingPerformer}><PerformerSelect row={row} ctx={ctx} invalid /></div>
        )}
        <PrepayTag row={row} />
        {row.isProduct && <Tag className={styles.product}>Товар</Tag>}
        {row.quantity > 1 && <span className={styles.total}>= {formatPrice(row.price * row.quantity)}</span>}
      </div>

      {open && (
        <div className={styles.details}>
          <label className={styles.detail}>
            <span className={styles.label}>Количество</span>
            <InputNumber
              min={1}
              max={99}
              size="small"
              value={row.quantity}
              onChange={v => ctx.update(row.key, { quantity: v || 1 })}
            />
          </label>
          {!row.isProduct && ctx.employeeOptions.length > 0 && (
            <div className={cn(styles.detail, styles.performer)}>
              <span className={styles.label}>Сотрудник</span>
              <div className={styles.performerSelect}><ItemServiceman row={row} ctx={ctx} /></div>
              <SplitButton row={row} ctx={ctx} />
            </div>
          )}
          <Button
            size="small"
            icon={<DollarOutlined />}
            disabled={ctx.prepaymentLocked}
            title={ctx.prepaymentLocked ? 'Предоплата недоступна для закрытых записей' : undefined}
            onClick={() => ctx.openPrepay(row)}
          >
            Предоплата
          </Button>
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { Button, InputNumber, Select, Tag } from 'antd';
import cn from 'classnames';
import { DeleteOutlined, DollarOutlined, DownOutlined } from '@ant-design/icons';
import { formatPrice } from '@/utils/formatters';
import { splitEntryName } from '@/utils/itemSide';
import { SelectedService, ServiceRowContext } from '../../types';
import { groupThousands, hasSplit } from '../../calc';
import { PrepayTag } from '../PrepayTag';
import { SideSwitch } from '../SideSwitch';
import { ItemServiceman, SplitButton } from '../ItemServiceman';
import styles from './ServiceRow.module.scss';

interface Props {
  row: SelectedService;
  ctx: ServiceRowContext;
  invalid: boolean;
}

/** Кто делает услугу — только если это не основной сотрудник записи */
function performerNote(row: SelectedService, main: string): string | null {
  if (row.isProduct) return null;
  if (hasSplit(row)) return row.servicemanSplit!.map(splitEntryName).join(', ');
  return row.servicemanName && row.servicemanName !== main ? row.servicemanName : null;
}

/** Услуга в записи: название, сторона и цена; количество, сотрудник и предоплата — по нажатию */
export const ServiceRow: React.FC<Props> = ({ row, ctx, invalid }) => {
  const [open, setOpen] = useState(false);
  const performer = performerNote(row, ctx.defaultServiceman);
  const warrantyOwner = row.isWarranty && !row.isProduct
    ? row.warrantyServiceman || ctx.defaultServiceman || row.servicemanName : null;

  return (
    <div className={styles.row} data-invalid={invalid || undefined}>
      <div className={styles.main}>
        <button type="button" className={styles.toggle} aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <DownOutlined className={cn(styles.arrow, { [styles.arrowOpen]: open })} />
          <span className={styles.info}>
            <span className={styles.name}>{row.serviceName}</span>
            {(performer || warrantyOwner) && (
              <span className={styles.meta}>
                {[performer, warrantyOwner && `гарантия — ${warrantyOwner}`].filter(Boolean).join(' · ')}
              </span>
            )}
          </span>
        </button>
        <div className={styles.money}>
          {row.quantity > 1 && <span className={styles.quantity}>{row.quantity} ×</span>}
          <InputNumber
            min={0}
            value={row.price}
            onChange={v => ctx.update(row.serviceId, { price: v || 0 })}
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
            onClick={() => ctx.remove(row.serviceId)}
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
            value={row.equipmentId || undefined}
            onChange={v => ctx.update(row.serviceId, { equipmentId: v })}
            allowClear
            options={ctx.equipmentOptions}
            optionFilterProp="label"
            showSearch
            popupMatchSelectWidth={false}
          />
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
              onChange={v => ctx.update(row.serviceId, { quantity: v || 1 })}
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

import React, { useEffect, useState } from 'react';
import { Button, Checkbox, InputNumber, Modal, Select } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { ServicemanSplitEntry } from '@/types';
import { formatPrice } from '@/utils/formatters';
import { SPLIT_SIDE_LABEL, isSplitBySides, splitBySides, withoutSides } from '@/utils/itemSide';
import { useNotify } from '@/hooks/useNotify';
import { ItemRow, validateSplit } from '../closeDeal.utils';
import { ServicemanOption, renderServicemanOption, servicemanLabelRender } from '@/components/ServicemanBadge';
import styles from './ServicemanSplitModal.module.scss';

interface Props {
  open: boolean;
  item: ItemRow | undefined;
  /** Исполнитель записи — первый в разделении, если у позиции сотрудник не выбран */
  defaultServiceman: string;
  employeeOptions: ServicemanOption[];
  onCancel: () => void;
  onSave: (entries: ServicemanSplitEntry[]) => void;
}

/** Разделение чистой прибыли услуги между несколькими сотрудниками */
export const ServicemanSplitModal: React.FC<Props> = ({ open, item, defaultServiceman, employeeOptions, onCancel, onSave }) => {
  const notify = useNotify();
  const [entries, setEntries] = useState<ServicemanSplitEntry[]>([]);

  // При открытии — сохранённое разделение или исполнитель со всей прибылью + пустая строка
  useEffect(() => {
    if (!open || !item) return;
    setEntries(item.split && item.split.length >= 2 ? item.split : [
      { name: item.servicemanName || defaultServiceman, amount: item.netProfit },
      { name: '', amount: 0 },
    ]);
  }, [open, item, defaultServiceman]);

  const update = (idx: number, patch: Partial<ServicemanSplitEntry>) =>
    setEntries(prev => prev.map((e, i) => (i === idx ? { ...e, ...patch } : e)));

  // Пара (количество 2): можно разделить по сторонам — левая одному, правая другому
  const canSplitBySides = item?.side === 'PAIR';
  const bySides = canSplitBySides && isSplitBySides(entries);
  const toggleBySides = (on: boolean) =>
    setEntries(prev => (on ? splitBySides(prev, item?.netProfit ?? 0) : withoutSides(prev)));

  const save = () => {
    const result = validateSplit(entries, item?.netProfit);
    if (result.ok) {
      onSave(result.entries);
      return;
    }
    if (result.reason === 'tooFew') {
      notify.warning('Укажите минимум двух сотрудников');
    } else {
      notify.warning(
        'Сумма превышает чистую прибыль',
        `Указано: ${formatPrice(result.total)}, чистая прибыль услуги: ${formatPrice(item?.netProfit ?? 0)}`,
      );
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onCancel}
      title={item ? `Разделить: ${item.serviceName}` : 'Разделить между сотрудниками'}
      width={480}
      footer={null}
      destroyOnHidden
    >
      {item && (
        <div className={styles.profit}>
          Чистая прибыль по услуге: <strong className={styles.profitValue}>{formatPrice(item.netProfit)}</strong>
        </div>
      )}

      <div className={styles.entries}>
        {entries.map((entry, idx) => (
          <div key={idx} className={styles.entry}>
            {bySides && entry.side && <span className={styles.side}>{SPLIT_SIDE_LABEL[entry.side]}</span>}
            <Select
              className={styles.entryName}
              placeholder="Сотрудник"
              value={entry.name || undefined}
              onChange={v => update(idx, { name: v })}
              options={employeeOptions}
              optionRender={renderServicemanOption}
              labelRender={servicemanLabelRender(employeeOptions)}
            />
            <InputNumber
              className={styles.entryAmount}
              placeholder="Сумма"
              min={0}
              value={entry.amount || undefined}
              onChange={v => update(idx, { amount: v ?? 0 })}
              suffix="BYN"
            />
            {entries.length > 2 && !bySides && (
              <Button
                type="text"
                danger
                icon={<DeleteOutlined />}
                onClick={() => setEntries(prev => prev.filter((_, i) => i !== idx))}
              />
            )}
          </div>
        ))}
      </div>

      {!bySides && (
        <Button
          type="dashed"
          icon={<PlusOutlined />}
          onClick={() => setEntries(prev => [...prev, { name: '', amount: 0 }])}
          className={styles.addButton}
        >
          Добавить сотрудника
        </Button>
      )}

      {canSplitBySides && (
        <Checkbox className={styles.bySides} checked={bySides} onChange={e => toggleBySides(e.target.checked)}>
          Разделить по сторонам
        </Checkbox>
      )}

      <div className={styles.footer}>
        <Button onClick={onCancel}>Отмена</Button>
        <Button type="primary" onClick={save}>Сохранить</Button>
      </div>
    </Modal>
  );
};

import React, { useState } from 'react';
import { Select, InputNumber, Button, Modal, Checkbox } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { ServicemanSplitEntry } from '@/types';
import { formatPrice } from '@/utils/formatters';
import { SPLIT_SIDE_LABEL, isSplitBySides, splitBySides, withoutSides } from '@/utils/itemSide';
import { useNotify } from '@/hooks/useNotify';
import { SelectedService } from '../../types';
import { initialSplitEntries, validateSplit } from '../../calc';
import { ServicemanOption, renderServicemanOption, servicemanLabelRender } from '@/components/ServicemanBadge';
import styles from './SplitModal.module.scss';

interface Props {
  /** Позиция, работу по которой делят; null — окно закрыто */
  item: SelectedService | null;
  /** Чистая прибыль позиции — больше неё разделить нельзя */
  netProfit: number;
  defaultServiceman: string;
  employeeOptions: ServicemanOption[];
  onSave: (serviceId: string, entries: ServicemanSplitEntry[]) => void;
  onCancel: () => void;
}

/** Разделение заработка по услуге между несколькими сотрудниками */
export const SplitModal: React.FC<Props> = ({ item, netProfit, defaultServiceman, employeeOptions, onSave, onCancel }) => {
  const notify = useNotify();
  const [entries, setEntries] = useState<ServicemanSplitEntry[]>([]);
  const [entriesFor, setEntriesFor] = useState<SelectedService | null>(null);

  // Строки — при открытии окна, сразу при рендере (без кадра со старыми значениями)
  if (item !== entriesFor) {
    setEntriesFor(item);
    if (item) setEntries(initialSplitEntries(item, defaultServiceman, netProfit));
  }

  const updateEntry = (idx: number, patch: Partial<ServicemanSplitEntry>) =>
    setEntries(prev => prev.map((e, i) => (i === idx ? { ...e, ...patch } : e)));

  // Пара (количество 2): можно разделить по сторонам — левая одному, правая другому
  const canSplitBySides = item?.side === 'PAIR';
  const bySides = canSplitBySides && isSplitBySides(entries);
  const toggleBySides = (on: boolean) =>
    setEntries(prev => (on ? splitBySides(prev, netProfit) : withoutSides(prev)));

  const handleSave = () => {
    if (!item) return;
    const result = validateSplit(entries, netProfit);
    if (!result.ok) {
      if (result.reason === 'tooFew') notify.warning('Укажите минимум двух сотрудников');
      else notify.warning(
        'Сумма превышает чистую прибыль',
        `Указано: ${formatPrice(result.total)}, чистая прибыль услуги: ${formatPrice(netProfit)}`,
      );
      return;
    }
    onSave(item.serviceId, result.entries);
  };

  return (
    <Modal
      open={!!item}
      onCancel={onCancel}
      title={item ? `Разделить: ${item.serviceName}` : 'Разделить между сотрудниками'}
      width={480}
      footer={null}
      destroyOnHidden
    >
      {item && (
        <div className={styles.profit}>
          Чистая прибыль по услуге:{' '}
          <strong className={styles.profitValue}>{formatPrice(netProfit)}</strong>
        </div>
      )}

      <div className={styles.entries}>
        {entries.map((entry, idx) => (
          <div key={idx} className={styles.entry}>
            {bySides && entry.side && <span className={styles.side}>{SPLIT_SIDE_LABEL[entry.side]}</span>}
            <Select
              className={styles.name}
              placeholder="Сотрудник"
              value={entry.name || undefined}
              onChange={v => updateEntry(idx, { name: v })}
              options={employeeOptions}
              optionRender={renderServicemanOption}
              labelRender={servicemanLabelRender(employeeOptions)}
              optionFilterProp="label"
              showSearch
            />
            <InputNumber
              className={styles.amount}
              placeholder="Сумма"
              min={0}
              value={entry.amount || undefined}
              onChange={v => updateEntry(idx, { amount: v ?? 0 })}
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
          className={styles.add}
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
        <Button type="primary" onClick={handleSave}>Сохранить</Button>
      </div>
    </Modal>
  );
};

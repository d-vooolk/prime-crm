import React, { useMemo } from 'react';
import { Select } from 'antd';
import { useAllServicemen } from '@/hooks/useReferenceData';
import { renderServicemanOption, servicemanLabelRender, toServicemanOption } from '@/components/ServicemanBadge';
import styles from './WarrantyServicemanSelect.module.scss';

interface Props {
  /** Выбранный вручную; пусто — повторяет основного сотрудника записи */
  value?: string | null;
  /** Кому гарантия засчитается, если ничего не выбирать */
  defaultName?: string;
  onChange: (name: string | null) => void;
}

/**
 * «Чья гарантия»: кто делал автомобиль. Гарантию мог сделать другой сотрудник (например, этот заболел),
 * а в счётчик она идёт тому, кто указан здесь. Уволенные тоже в списке: авто мог делать и он
 */
export const WarrantyServicemanSelect: React.FC<Props> = ({ value, defaultName, onChange }) => {
  const { data: servicemen } = useAllServicemen();
  const options = useMemo(() => (servicemen ?? [])
    .filter(s => s.isPerformer)
    .sort((a, b) => Number(!!a.isDismissed) - Number(!!b.isDismissed))
    .map(s => ({ ...toServicemanOption(s), ...(s.isDismissed && { label: `${s.name} (уволен)` }) })), [servicemen]);

  return (
    <label className={styles.field}>
      <span className={styles.label}>Чья гарантия</span>
      <Select
        size="small"
        className={styles.select}
        value={value || defaultName || undefined}
        placeholder="Кто делал авто"
        onChange={(v?: string) => onChange(v ?? null)}
        // Крестик возвращает основного сотрудника
        allowClear={!!value}
        options={options}
        optionRender={renderServicemanOption}
        labelRender={servicemanLabelRender(options)}
        optionFilterProp="label"
        showSearch
        popupMatchSelectWidth={false}
      />
    </label>
  );
};

import React, { useState } from 'react';
import { Select } from 'antd';
import { renderServicemanOption, servicemanLabelRender, toServicemanOption } from '@/components/ServicemanBadge';
import { useAllServicemen, useEquipment } from '@/hooks/useReferenceData';
import styles from './DetailFill.module.scss';

/** Выбранное сразу сохраняется; пока сохраняется — второй раз не выбрать */
function useFill(onFill: (value: string) => Promise<void>) {
  const [value, setValue] = useState<string>();
  const fill = async (next: string) => {
    setValue(next);
    await onFill(next);
    // Не сохранилось — поле снова пустое; сохранилось — его уже нет на экране
    setValue(undefined);
  };
  return { value, loading: value !== undefined, disabled: value !== undefined, onChange: (v: string) => { void fill(v); } };
}

/** Основной сотрудник записи, пока он не указан */
export const ServicemanFill: React.FC<{ onFill: (patch: { serviceman: string }) => Promise<void> }> = ({ onFill }) => {
  const { data: servicemen = [] } = useAllServicemen();
  const field = useFill(serviceman => onFill({ serviceman }));
  const options = servicemen.filter(s => s.isPerformer && !s.isDismissed).map(toServicemanOption);
  return (
    <Select
      {...field}
      size="small"
      className={styles.field}
      placeholder="Выберите сотрудника"
      aria-label="Сотрудник"
      options={options}
      optionRender={renderServicemanOption}
      labelRender={servicemanLabelRender(options)}
      popupMatchSelectWidth={false}
    />
  );
};

/** Модуль услуги, пока он не указан */
export const EquipmentFill: React.FC<{ onFill: (equipmentId: string) => Promise<void> }> = ({ onFill }) => {
  const { data: equipment = [] } = useEquipment();
  const field = useFill(onFill);
  return (
    <Select
      {...field}
      size="small"
      className={styles.field}
      placeholder="Выберите Bi-Led модуль"
      aria-label="Bi-Led модуль"
      options={equipment.map(e => ({ value: e.id, label: e.name }))}
      optionFilterProp="label"
      showSearch
      popupMatchSelectWidth={false}
    />
  );
};

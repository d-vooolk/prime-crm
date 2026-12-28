import React, { useMemo, useState } from 'react';
import { Select } from 'antd';
import { Category, Equipment, Serviceman, ServicemanSplitEntry } from '@/types';
import { formatPrice } from '@/utils/formatters';
import { useAllServicemen, useEquipment, useServiceCategories } from '@/hooks/useReferenceData';
import { renderServicemanOption, servicemanLabelRender, toServicemanOption } from '@/components/ServicemanBadge';
import { RecordFormData, SelectedService, ServiceRowContext } from '../../types';
import type { DealErrors } from '../../deal';
import { FormErrors } from '../../recordForm';
import { PrepaidFields, addService, itemNetProfit, patchItem, sortCategoriesByUsage, withMainServiceman } from '../../calc';
import { Block, Field } from '../Block';
import { ServiceRow } from '../ServiceRow';
import { SplitModal } from '../SplitModal';
import { PrepayModal } from '../PrepayModal';
import styles from './ServicesBlock.module.scss';

interface Props {
  data: RecordFormData;
  errors: FormErrors;
  onChange: (data: Partial<RecordFormData>) => void;
  /**
   * Окно сделки: сверху — основной сотрудник, у услуг — исполнитель и прибыль. Закрытая сделка (closed):
   * предоплату не меняют, сторона не обязательна
   */
  deal?: { closed: boolean; errors: DealErrors };
}

const EMPTY_CATEGORIES: Category[] = [];
const EMPTY_EQUIPMENT: Equipment[] = [];
const EMPTY_SERVICEMEN: Serviceman[] = [];
const NO_ERRORS = {};

/** Услуги записи: выбор, цены, исполнители и предоплата */
export const ServicesBlock: React.FC<Props> = ({ data, errors, onChange, deal }) => {
  const closed = !!deal?.closed;
  const { data: categories = EMPTY_CATEGORIES } = useServiceCategories();
  const { data: equipment = EMPTY_EQUIPMENT } = useEquipment();
  const { data: allServicemen = EMPTY_SERVICEMEN } = useAllServicemen();

  const [prepayKey, setPrepayKey] = useState<string | null>(null);
  const [splitKey, setSplitKey] = useState<string | null>(null);

  const employeeOptions = useMemo(
    () => allServicemen.filter(e => e.isPerformer && !e.isDismissed).map(toServicemanOption),
    [allServicemen],
  );

  const serviceOptions = useMemo(() => sortCategoriesByUsage(categories).map(cat => ({
    label: cat.name,
    options: cat.services.map(s => ({ value: s.id, label: `${s.name} — ${formatPrice(s.standardPrice)}` })),
  })), [categories]);

  const handleServiceSelect = (serviceId: string) => {
    for (const cat of categories) {
      const service = cat.services.find(s => s.id === serviceId);
      if (service) {
        onChange({ services: addService(data.services, service, cat.name) });
        return;
      }
    }
  };

  const updateServices = (key: string, patch: Partial<SelectedService>) => {
    onChange({ services: data.services.map(s => (s.key === key ? patchItem(s, patch) : s)) });
  };

  const ctx: ServiceRowContext = {
    update: updateServices,
    remove: key => onChange({ services: data.services.filter(s => s.key !== key) }),
    openPrepay: row => setPrepayKey(row.key),
    openSplit: row => setSplitKey(row.key),
    // Снимаем разделение — позиция снова наследует основного сотрудника записи
    cancelSplit: key => updateServices(key, { servicemanSplit: null, servicemanName: null }),
    equipmentOptions: equipment.map(e => ({ value: e.id, label: e.name })),
    employeeOptions,
    defaultServiceman: data.serviceman,
    prepaymentLocked: closed,
    sidesOptional: closed,
    ...(deal && { profitOf: (row: SelectedService) => itemNetProfit(row, equipment) }),
  };

  const saveSplit = (key: string, entries: ServicemanSplitEntry[]) => {
    updateServices(key, { servicemanSplit: entries, servicemanName: null });
    setSplitKey(null);
  };

  const savePrepayment = (key: string, prepaid: PrepaidFields) => {
    updateServices(key, prepaid);
    setPrepayKey(null);
  };

  const byKey = (key: string | null) => (key ? data.services.find(s => s.key === key) ?? null : null);
  const splitService = byKey(splitKey);

  return (
    <Block title="Услуги">
      {deal && employeeOptions.length > 0 && (
        <div className={styles.main}>
          <Field label="Основной сотрудник" required error={deal.errors.serviceman}>
            <Select
              value={data.serviceman || undefined}
              onChange={(v?: string) => onChange({
                serviceman: v ?? '', services: withMainServiceman(data.services, data.serviceman, v ?? ''),
              })}
              placeholder="Выберите сотрудника"
              allowClear
              options={employeeOptions}
              optionRender={renderServicemanOption}
              labelRender={servicemanLabelRender(employeeOptions)}
            />
          </Field>
        </div>
      )}
      <Select
        showSearch
        className={styles.picker}
        value={null}
        status={errors.services ? 'error' : undefined}
        onChange={(id: string | null) => { if (id) handleServiceSelect(id); }}
        placeholder="Добавить услугу или товар..."
        optionFilterProp="label"
        options={serviceOptions}
      />
      {errors.services && <div className={styles.error} data-invalid>{errors.services}</div>}

      {data.services.map(row => (
        <ServiceRow
          key={row.key}
          row={row}
          ctx={ctx}
          errors={deal ? deal.errors.rows[row.key] ?? NO_ERRORS : { side: !!errors.sides && !!row.bySides && !row.side }}
        />
      ))}

      <SplitModal
        item={splitService}
        netProfit={splitService ? itemNetProfit(splitService, equipment) : 0}
        defaultServiceman={data.serviceman}
        employeeOptions={employeeOptions}
        onSave={saveSplit}
        onCancel={() => setSplitKey(null)}
      />
      <PrepayModal
        item={byKey(prepayKey)}
        onSave={savePrepayment}
        onCancel={() => setPrepayKey(null)}
      />
    </Block>
  );
};

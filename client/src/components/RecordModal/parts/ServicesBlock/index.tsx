import React, { useMemo, useState } from 'react';
import { Select } from 'antd';
import { Category, Equipment, Serviceman, ServicemanSplitEntry } from '@/types';
import { formatPrice } from '@/utils/formatters';
import { useAllServicemen, useEquipment, useServiceCategories } from '@/hooks/useReferenceData';
import { toServicemanOption } from '@/components/ServicemanBadge';
import { RecordFormData, SelectedService, ServiceRowContext } from '../../types';
import { FormErrors } from '../../recordForm';
import { PrepaidFields, addService, itemNetProfit, patchItem, sortCategoriesByUsage } from '../../calc';
import { Block } from '../Block';
import { ServiceRow } from '../ServiceRow';
import { SplitModal } from '../SplitModal';
import { PrepayModal } from '../PrepayModal';
import styles from './ServicesBlock.module.scss';

interface Props {
  data: RecordFormData;
  errors: FormErrors;
  onChange: (data: Partial<RecordFormData>) => void;
  /** Закрытая сделка: предоплату не меняют, сторона не обязательна */
  closed: boolean;
}

const EMPTY_CATEGORIES: Category[] = [];
const EMPTY_EQUIPMENT: Equipment[] = [];
const EMPTY_SERVICEMEN: Serviceman[] = [];

/** Услуги записи: выбор, цены, исполнители и предоплата */
export const ServicesBlock: React.FC<Props> = ({ data, errors, onChange, closed }) => {
  const { data: categories = EMPTY_CATEGORIES } = useServiceCategories();
  const { data: equipment = EMPTY_EQUIPMENT } = useEquipment();
  const { data: allServicemen = EMPTY_SERVICEMEN } = useAllServicemen();

  const [prepayServiceId, setPrepayServiceId] = useState<string | null>(null);
  const [splitServiceId, setSplitServiceId] = useState<string | null>(null);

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

  const updateServices = (serviceId: string, patch: Partial<SelectedService>) => {
    onChange({ services: data.services.map(s => (s.serviceId === serviceId ? patchItem(s, patch) : s)) });
  };

  const ctx: ServiceRowContext = {
    update: updateServices,
    remove: serviceId => onChange({ services: data.services.filter(s => s.serviceId !== serviceId) }),
    openPrepay: row => setPrepayServiceId(row.serviceId),
    openSplit: row => setSplitServiceId(row.serviceId),
    // Снимаем разделение — позиция снова наследует основного сотрудника записи
    cancelSplit: serviceId => updateServices(serviceId, { servicemanSplit: null, servicemanName: null }),
    equipmentOptions: equipment.map(e => ({ value: e.id, label: e.name })),
    employeeOptions,
    defaultServiceman: data.serviceman,
    prepaymentLocked: closed,
    sidesOptional: closed,
  };

  const saveSplit = (serviceId: string, entries: ServicemanSplitEntry[]) => {
    updateServices(serviceId, { servicemanSplit: entries, servicemanName: null });
    setSplitServiceId(null);
  };

  const savePrepayment = (serviceId: string, prepaid: PrepaidFields) => {
    updateServices(serviceId, prepaid);
    setPrepayServiceId(null);
  };

  const byId = (id: string | null) => (id ? data.services.find(s => s.serviceId === id) ?? null : null);
  const splitService = byId(splitServiceId);

  return (
    <Block title="Услуги">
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
          key={row.serviceId}
          row={row}
          ctx={ctx}
          invalid={!!errors.sides && !!row.bySides && !row.side}
        />
      ))}

      <SplitModal
        item={splitService}
        netProfit={splitService ? itemNetProfit(splitService, equipment) : 0}
        defaultServiceman={data.serviceman}
        employeeOptions={employeeOptions}
        onSave={saveSplit}
        onCancel={() => setSplitServiceId(null)}
      />
      <PrepayModal
        item={byId(prepayServiceId)}
        onSave={savePrepayment}
        onCancel={() => setPrepayServiceId(null)}
      />
    </Block>
  );
};

import React from 'react';
import { Collapse, Select } from 'antd';
import { ClientSource, Serviceman } from '@/types';
import { useClientSources, useServicemen } from '@/hooks/useReferenceData';
import { useAuthStore } from '@/store/authStore';
import { hasStaffAndCash } from '@/utils/roles';
import { renderServicemanOption, servicemanLabelRender, toServicemanOption } from '@/components/ServicemanBadge';
import { RecordFormData } from '../../types';
import { Field, Fields } from '../Block';
import styles from './ExtraFields.module.scss';

interface Props {
  data: RecordFormData;
  onChange: (data: Partial<RecordFormData>) => void;
}

const EMPTY_SERVICEMEN: Serviceman[] = [];
const EMPTY_SOURCES: ClientSource[] = [];

/** Источники из настроек; уже сохранённый в записи, но скрытый оттуда — тоже */
function useSourceOptions(data: RecordFormData) {
  const { data: sources = EMPTY_SOURCES } = useClientSources();
  const options = sources.map(s => ({ value: s.id, label: s.name }));
  const saved = data.savedClientSource;
  if (saved && !options.some(o => o.value === saved.id)) options.push({ value: saved.id, label: saved.name });
  return options;
}

/** Откуда пришёл клиент — для статистики каналов привлечения на дашборде */
export const SourceField: React.FC<Props & { required?: boolean; error?: string }> = ({ data, onChange, required, error }) => {
  // В облегчённом режиме (после тревожной кнопки) источников клиента нет
  const withStaff = hasStaffAndCash(useAuthStore(s => s.user));
  const options = useSourceOptions(data);
  if (!withStaff) return null;
  return (
    <Field label="Источник клиента" required={required} error={error} wide>
      <Select
        value={data.clientSourceId ?? undefined}
        onChange={v => onChange({ clientSourceId: v ?? null })}
        placeholder="Откуда узнал о нас"
        allowClear={!required}
        options={options}
        showSearch
        optionFilterProp="label"
      />
    </Field>
  );
};

/** «Дополнительно»: мастер приёмщик и источник. Свёрнуто, выбранное видно в заголовке */
export const ExtraFields: React.FC<Props & { withSource: boolean }> = ({ data, onChange, withSource }) => {
  const withStaff = hasStaffAndCash(useAuthStore(s => s.user));
  const { data: servicemen = EMPTY_SERVICEMEN } = useServicemen();
  const sourceOptions = useSourceOptions(data);
  if (!withStaff) return null;

  const receptionistOptions = servicemen.filter(s => s.isReceptionist && !s.isDismissed).map(toServicemanOption);
  const source = sourceOptions.find(o => o.value === data.clientSourceId)?.label;
  const summary = [
    `приёмщик — ${data.receptionist || 'не выбран'}`,
    withSource && `источник — ${source || 'не указан'}`,
  ].filter(Boolean).join(', ');

  return (
    <Collapse
      className={styles.extra}
      items={[{
        key: 'extra',
        label: <><span className={styles.title}>Дополнительно</span> <span className={styles.summary}>{summary}</span></>,
        children: (
          <Fields>
            <Field label="Мастер приёмщик" wide>
              <Select
                value={data.receptionist || undefined}
                onChange={v => onChange({ receptionist: v ?? '' })}
                placeholder="Выберите мастера"
                allowClear
                options={receptionistOptions}
                optionRender={renderServicemanOption}
                labelRender={servicemanLabelRender(receptionistOptions)}
              />
            </Field>
            {withSource && <SourceField data={data} onChange={onChange} />}
          </Fields>
        ),
      }]}
    />
  );
};

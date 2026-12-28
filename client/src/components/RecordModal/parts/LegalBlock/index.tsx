import React, { useCallback, useRef, useState } from 'react';
import { AutoComplete, Button, Input, Select } from 'antd';
import dayjs, { Dayjs } from 'dayjs';
import { recordsApi, CompanySuggestion } from '@/api/records.api';
import { DatePicker } from '@/components/Shared/DatePicker';
import { useNotify } from '@/hooks/useNotify';
import { getErrorMessage } from '@/utils/errors';
import { WARRANTY_OPTIONS } from '@/utils/print/warranty';
import { RecordFormData } from '../../types';
import { FormErrors } from '../../recordForm';
import { companyFields, missingLegalDetails } from '../../legal';
import { Block, Field, Fields } from '../Block';
import { LegalDetailsModal } from '../LegalDetailsModal';
import styles from './LegalBlock.module.scss';

interface Props {
  data: RecordFormData;
  errors: FormErrors;
  onChange: (data: Partial<RecordFormData>) => void;
  /** Окно сделки: гарантия — в данных сделки */
  hideWarranty?: boolean;
}

/** Юрлицо: главное для договора; остальные реквизиты — в отдельном окне, у знакомой организации подставятся сами */
export const LegalBlock: React.FC<Props> = ({ data, errors, onChange, hideWarranty = false }) => {
  const notify = useNotify();
  const [suggestions, setSuggestions] = useState<CompanySuggestion[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const searchSeq = useRef(0);
  const missing = missingLegalDetails(data);

  const handleSearch = useCallback(async (value: string) => {
    onChange({ legalCompanyName: value });
    const seq = ++searchSeq.current;
    if (value.length < 2) {
      setSuggestions([]);
      return;
    }
    try {
      const results = await recordsApi.searchCompanies(value);
      if (seq === searchSeq.current) setSuggestions(results);
    } catch (e) {
      if (seq !== searchSeq.current) return;
      setSuggestions([]);
      notify.toast.error({ content: `Поиск организации не удался: ${getErrorMessage(e)}`, key: 'company-search' });
    }
  }, [onChange, notify]);

  const handleSelect = (value: string) => {
    const company = suggestions.find(c => c.legalCompanyName === value);
    if (company) onChange(companyFields(company));
  };

  return (
    <Block
      title="Юрлицо"
      extra={<Button size="small" onClick={() => setDetailsOpen(true)}>Реквизиты и подписанты</Button>}
    >
      <Fields>
        <Field label="Организация" wide>
          <AutoComplete
            value={data.legalCompanyName}
            onSearch={handleSearch}
            onSelect={handleSelect}
            options={suggestions.map(c => ({
              value: c.legalCompanyName,
              label: (
                <div>
                  <div className={styles.optionTitle}>{c.legalCompanyName}</div>
                  {c.legalUnp && <div className={styles.optionMeta}>УНП: {c.legalUnp}</div>}
                </div>
              ),
            }))}
          >
            <Input placeholder="ООО «Название»" />
          </AutoComplete>
        </Field>
        <Field label="УНП">
          <Input
            value={data.legalUnp}
            onChange={e => onChange({ legalUnp: e.target.value })}
            placeholder="000000000"
            inputMode="numeric"
          />
        </Field>
        <Field label="VIN">
          <Input
            value={data.legalVin || ''}
            onChange={e => onChange({ legalVin: e.target.value.toUpperCase() })}
            placeholder="WAUZZZ4B7BN012345"
          />
        </Field>
        <Field label="Окончание работ">
          <DatePicker
            value={data.legalEndDate ? dayjs(data.legalEndDate) : null}
            onChange={(d: Dayjs | null) => onChange({ legalEndDate: d?.toISOString() || '' })}
            format="DD.MM.YYYY"
          />
        </Field>
        {/* На модули — гарантия производителя из справочника оборудования */}
        {!hideWarranty && (
          <Field label="Гарантия на работу" required error={errors.legalWarranty}>
            <Select
              value={data.legalWarranty || undefined}
              onChange={v => onChange({ legalWarranty: v })}
              placeholder="Выберите срок"
              options={WARRANTY_OPTIONS}
            />
          </Field>
        )}
      </Fields>
      {missing.length > 0 && (
        <div className={styles.missing}>Для договора и счёта не заполнено: {missing.join(', ')}</div>
      )}
      <LegalDetailsModal open={detailsOpen} onClose={() => setDetailsOpen(false)} data={data} onChange={onChange} />
    </Block>
  );
};

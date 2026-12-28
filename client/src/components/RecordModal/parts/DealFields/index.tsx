import React from 'react';
import { Input, Select } from 'antd';
import { WARRANTY_OPTIONS } from '@/utils/print/warranty';
import type { DealErrors, DealForm } from '../../deal';
import type { RecordFormData } from '../../types';
import { Block, Field, Fields } from '../Block';
import { SourceField } from '../ExtraFields';
import styles from './DealFields.module.scss';

interface Props {
  data: RecordFormData;
  onChange: (data: Partial<RecordFormData>) => void;
  deal: DealForm;
  onChangeDeal: (patch: Partial<DealForm>) => void;
  errors: DealErrors;
  /** У прошлых сделок источника могло не быть */
  sourceRequired: boolean;
}

/** Окно сделки: гарантия, источник, недостатки и рекомендации — они печатаются в акте */
export const DealFields: React.FC<Props> = ({ data, onChange, deal, onChangeDeal, errors, sourceRequired }) => (
  <Block title="Сделка">
    <div className={styles.fields}>
      <Fields>
        <SourceField data={data} onChange={onChange} required={sourceRequired} error={errors.source} />
        <Field label="Гарантия на работу" wide>
          <Select
            value={deal.warranty}
            onChange={(warranty?: string) => onChangeDeal({ warranty })}
            placeholder="Выберите срок"
            allowClear
            options={WARRANTY_OPTIONS}
          />
        </Field>
      </Fields>
      <Field label="Обнаруженные недостатки">
        <Input.TextArea
          value={deal.defects}
          onChange={e => onChangeDeal({ defects: e.target.value })}
          autoSize={{ minRows: 2, maxRows: 8 }}
          placeholder="Что обнаружили в ходе работ"
        />
      </Field>
      <Field label="Рекомендации">
        <Input.TextArea
          value={deal.recommendations}
          onChange={e => onChangeDeal({ recommendations: e.target.value })}
          autoSize={{ minRows: 2, maxRows: 8 }}
          placeholder="Замена, повторный осмотр и т.п."
        />
      </Field>
    </div>
  </Block>
);

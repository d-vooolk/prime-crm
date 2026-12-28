import React, { useCallback, useRef, useState } from 'react';
import { AutoComplete, Button, Input, Segmented } from 'antd';
import MaskedInput from 'antd-mask-input';
import { clientsApi } from '@/api/clients.api';
import { Client } from '@/types';
import { useNotify } from '@/hooks/useNotify';
import { getErrorMessage } from '@/utils/errors';
import { RecordFormData } from '../../types';
import { FormErrors } from '../../recordForm';
import { isPhoneValid } from '../../calc';
import { Block, Field, Fields } from '../Block';
import { SourceField } from '../ExtraFields';
import styles from './ClientBlock.module.scss';

interface Props {
  data: RecordFormData;
  errors: FormErrors;
  onChange: (data: Partial<RecordFormData>) => void;
  /** Запись уже сохранена: правят данные её клиента, а не выбирают другого */
  editing: boolean;
  onSelectClient: (client: Client) => void;
  onResetClient: (phone?: string) => void;
}

const digitsOf = (phone: string) => phone.replace(/\D/g, '');

/** Клиент: поиск по телефону; найденный — одной строкой */
export const ClientBlock: React.FC<Props> = ({ data, errors, onChange, editing, onSelectClient, onResetClient }) => {
  const notify = useNotify();
  const [suggestions, setSuggestions] = useState<Client[]>([]);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  // Номер последнего поиска: ответы на устаревшие запросы (печатают быстро) отбрасываем
  const searchSeq = useRef(0);

  const handlePhoneSearch = useCallback(async (phone: string) => {
    const digits = digitsOf(phone);
    // Номер выбранного клиента исправили — это уже другой человек: иначе запись и SMS ушли бы прежнему
    if (!editing && data.clientId && digits !== digitsOf(data.clientPhone)) onResetClient(phone);
    else onChange({ clientPhone: phone });
    const seq = ++searchSeq.current;
    if (editing || digits.length < 7) {
      setSuggestions([]);
      return;
    }
    try {
      const results = await clientsApi.searchByPhone(phone);
      if (seq !== searchSeq.current) return;
      setSuggestions(results);
      // Номер набран целиком и такой клиент есть — выбираем сами
      const same = digits.length >= 12 && results.find(c => digitsOf(c.phone) === digits);
      if (same) onSelectClient(same);
    } catch (e) {
      if (seq !== searchSeq.current) return;
      setSuggestions([]);
      // Один key — при наборе номера ошибка не размножится на каждую цифру
      notify.toast.error({ content: `Поиск клиента не удался: ${getErrorMessage(e)}`, key: 'client-phone-search' });
    }
  }, [onChange, onResetClient, onSelectClient, editing, data.clientId, data.clientPhone, notify]);

  const handleSelect = (clientId: string) => {
    const client = suggestions.find(c => c.id === clientId);
    if (!client) return;
    // Ответ на последний набранный символ мог бы выбрать другого
    searchSeq.current++;
    onSelectClient(client);
  };

  const collapsed = !!data.clientId && !fieldsOpen && !!data.clientName.trim() && isPhoneValid(data.clientPhone);

  return (
    <Block
      title="Клиент"
      extra={(
        <Segmented
          size="small"
          value={data.isLegalEntity ? 'legal' : 'person'}
          onChange={v => onChange({ isLegalEntity: v === 'legal' })}
          options={[{ value: 'person', label: 'Физлицо' }, { value: 'legal', label: 'Юрлицо' }]}
        />
      )}
    >
      {collapsed ? (
        <div className={styles.selected}>
          <div className={styles.person}>
            <div className={styles.name}>{data.clientName}</div>
            <div className={styles.phone}>{data.clientPhone}</div>
          </div>
          {editing ? (
            <Button size="small" onClick={() => setFieldsOpen(true)}>Изменить</Button>
          ) : (
            <Button size="small" onClick={() => { setSuggestions([]); onResetClient(); }}>Другой клиент</Button>
          )}
        </div>
      ) : (
        <Fields>
          <Field label="Телефон" required error={errors.clientPhone} wide>
            <AutoComplete
              value={data.clientPhone}
              options={suggestions.map(c => ({
                value: c.id,
                label: (
                  <div>
                    <div className={styles.optionTitle}>{c.name}</div>
                    <div className={styles.optionMeta}>
                      {[c.phone, c.cars?.map(car => `${car.brand} ${car.model}`).join(', ')].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                ),
              }))}
              onSelect={handleSelect}
              onSearch={handlePhoneSearch}
            >
              <MaskedInput
                mask="+375 (00) 000-00-00"
                value={data.clientPhone}
                inputMode="tel"
                placeholder="+375 (29) 000-00-00"
              />
            </AutoComplete>
          </Field>
          <Field label={data.isLegalEntity ? 'ФИО представителя' : 'ФИО'} required error={errors.clientName} wide>
            <Input
              value={data.clientName}
              onChange={e => onChange({ clientName: e.target.value })}
              placeholder="Иванов Иван Иванович"
            />
          </Field>
          {/* У нового клиента источник на виду — для статистики каналов привлечения */}
          {!data.clientId && <SourceField data={data} onChange={onChange} />}
        </Fields>
      )}
      {data.clientCardNotes && <div className={styles.note}>Заметка о клиенте: {data.clientCardNotes}</div>}
    </Block>
  );
};

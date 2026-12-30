import React, { useEffect, useRef, useState } from 'react';
import { Form } from 'antd';
import { RecordOrigin } from '@/api/records.api';
import { useServicemen } from '@/hooks/useReferenceData';
import { useNotify } from '@/hooks/useNotify';
import { useAuthStore } from '@/store/authStore';
import { Record as CrmRecord } from '@/types';
import { hasStaffAndCash } from '@/utils/roles';
import { UNSAVED_CLASS } from '@/utils/unsavedInput';
import { DEFAULT_WARRANTY } from '@/utils/print/warranty';
import { ActTemplateModal } from '../RecordDetailModal/ActTemplateModal';
import { useRecordPrint, type DocumentKind } from '../RecordDetailModal/useRecordPrint';
import { RecordFormData } from './types';
import { errorNames, formErrors, FormErrors, isRescheduled, recordToFormData } from './recordForm';
import { useRecordForm } from './useRecordForm';
import { useWarrantyOwner } from './useWarrantyOwner';
import { saveRecord } from './saveRecord';
import { ClientBlock } from './parts/ClientBlock';
import { CarBlock } from './parts/CarBlock';
import { ScheduleFields } from './parts/ScheduleFields';
import { ServicesBlock } from './parts/ServicesBlock';
import { LegalBlock } from './parts/LegalBlock';
import { ExtraFields } from './parts/ExtraFields';
import { SummaryPanel } from './parts/SummaryPanel';
import styles from './RecordModal.module.scss';

interface Props {
  initial: RecordFormData;
  editRecord?: CrmRecord;
  origin?: RecordOrigin;
  isMobile: boolean;
  /** Сохранили и закончили */
  onSaved: () => void;
  /** Сохранили, окно остаётся открытым: новая запись или печать */
  onSavedInPlace: () => void;
  onCancel: () => void;
}

const NO_ERRORS: FormErrors = {};

/** Содержимое окна записи: новая или активная (сделка — DealModalContent). Состояние живёт, пока окно открыто */
export const RecordModalContent: React.FC<Props> = ({
  initial, editRecord, origin, isMobile, onSaved, onSavedInPlace, onCancel,
}) => {
  const notify = useNotify();
  const { data, cars, dirty, change, update, applyDefaults, selectClient, resetClient, reset } = useRecordForm(initial, editRecord);
  // Новая запись после сохранения остаётся в окне: дальше её правим, а не создаём вторую
  const [record, setRecord] = useState(editRecord);
  const [notifyReschedule, setNotifyReschedule] = useState(true);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  // Две быстрые кнопки подряд не создадут две записи: состояние обновится только к следующему кадру
  const busy = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const print = useRecordPrint(record ?? null);
  const { data: servicemen } = useServicemen();

  // Всё уже сохранено, окно осталось открытым
  const savedInPlace = !!record && record !== editRecord && !dirty;
  const rescheduled = !!record && isRescheduled(data, record);
  const errors = showErrors ? formErrors(data) : NO_ERRORS;

  // ─── Значения по умолчанию ────────────────────────

  useEffect(() => {
    if (data.receptionist) return;
    const def = servicemen?.find(s => s.isReceptionist && s.isDefault && !s.isDismissed);
    if (def) applyDefaults({ receptionist: def.name });
  }, [servicemen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Юрлицу сразу нужна гарантия на работу — она печатается в договоре
  useEffect(() => {
    if (data.isLegalEntity && !data.legalWarranty) applyDefaults({ legalWarranty: DEFAULT_WARRANTY });
  }, [data.isLegalEntity]); // eslint-disable-line react-hooks/exhaustive-deps

  // В облегчённом режиме (после тревожной кнопки) сотрудников нет
  const withStaff = hasStaffAndCash(useAuthStore(s => s.user));
  useWarrantyOwner(data, update, !record && withStaff);

  // ─── Сохранение и печать ──────────────────────────

  const validate = (): boolean => {
    const found = formErrors(data);
    if (Object.keys(found).length === 0) return true;
    setShowErrors(true);
    notify.warning('Заполните обязательные поля', `Не хватает: ${errorNames(found)}`);
    // Подписи под полями появятся в следующем кадре
    requestAnimationFrame(() => requestAnimationFrame(() => {
      scrollRef.current?.querySelector('[data-invalid]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }));
    return false;
  };

  const persist = async (): Promise<CrmRecord | null> => {
    if (busy.current || !validate()) return null;
    busy.current = true;
    setSaving(true);
    try {
      return await saveRecord(data, { record, origin, notifyReschedule: rescheduled && notifyReschedule });
    } catch (e: unknown) {
      notify.error(e, record ? 'Ошибка обновления записи' : 'Ошибка создания записи');
      return null;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  /** Сохранить, не закрывая окно: дальше в нём правят эту же запись */
  const saveInPlace = async (): Promise<CrmRecord | null> => {
    const saved = await persist();
    if (!saved) return null;
    setRecord(saved);
    reset({ ...recordToFormData(saved), clientCardNotes: data.clientCardNotes }, saved.car);
    setShowErrors(false);
    onSavedInPlace();
    notify.success(record ? 'Запись обновлена' : 'Запись создана');
    return saved;
  };

  const handleSubmit = async () => {
    if (savedInPlace) {
      onCancel();
      return;
    }
    // Новая запись остаётся на экране: можно сразу напечатать документы или поправить. Закрывает «Готово»
    if (!editRecord) {
      await saveInPlace();
      return;
    }
    if (!await persist()) return;
    notify.success('Запись обновлена');
    onSaved();
  };

  const handlePrint = async (kind: DocumentKind) => {
    if (record && !dirty) {
      await print.print(kind, record);
      return;
    }
    const saved = await saveInPlace();
    if (saved) await print.print(kind, saved);
  };

  return (
    <>
      {/* Поля свёрнутых блоков с экрана ушли, а введённое в них — нет: «Назад» сначала спросит */}
      <Form layout="vertical" className={`${styles.body} ${dirty ? UNSAVED_CLASS : ''}`}>
        <div className={styles.content} ref={scrollRef}>
          <ClientBlock
            data={data}
            errors={errors}
            onChange={change}
            editing={!!record}
            onSelectClient={selectClient}
            onResetClient={resetClient}
          />
          {data.isLegalEntity && <LegalBlock data={data} errors={errors} onChange={change} />}
          <CarBlock key={data.clientId ?? 'new'} data={data} errors={errors} onChange={change} cars={cars} />
          <ScheduleFields
            data={data}
            errors={errors}
            onChange={change}
            reschedule={rescheduled ? { notify: notifyReschedule, onChange: setNotifyReschedule } : undefined}
          />
          <ServicesBlock data={data} errors={errors} onChange={change} />
          <ExtraFields data={data} onChange={change} withSource={!!data.clientId} />
        </div>
        <SummaryPanel
          data={data}
          isMobile={isMobile}
          saving={saving}
          printing={print.printing}
          submitLabel={savedInPlace ? 'Готово' : record ? 'Сохранить' : 'Записать'}
          onSubmit={() => { void handleSubmit(); }}
          onCancel={savedInPlace ? undefined : onCancel}
          onPrint={kind => { void handlePrint(kind); }}
          printSaves={!record || dirty}
        />
      </Form>
      <ActTemplateModal
        choice={print.templateChoice}
        onSelect={id => print.setTemplateChoice(prev => (prev ? { ...prev, selectedId: id } : prev))}
        onCancel={() => print.setTemplateChoice(null)}
        onPrint={print.printChosenAct}
      />
    </>
  );
};

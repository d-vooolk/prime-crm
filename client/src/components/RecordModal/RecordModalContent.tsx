import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form } from 'antd';
import { clientsApi } from '@/api/clients.api';
import { RecordOrigin } from '@/api/records.api';
import { useCompanySettings, useServicemen } from '@/hooks/useReferenceData';
import { useNotify } from '@/hooks/useNotify';
import { Car, Client, Record as CrmRecord } from '@/types';
import { UNSAVED_CLASS } from '@/utils/unsavedInput';
import { DEFAULT_WARRANTY } from '@/utils/print/warranty';
import { ActTemplateModal } from '../RecordDetailModal/ActTemplateModal';
import { useRecordPrint, type DocumentKind } from '../RecordDetailModal/useRecordPrint';
import { RecordFormData } from './types';
import { carFields, carToPreselect, errorNames, formErrors, FormErrors, isRescheduled, recordToFormData } from './recordForm';
import { signatoryFields } from './legal';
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
  /** Сохранили перед печатью, окно остаётся открытым */
  onSavedInPlace: () => void;
  onCancel: () => void;
}

const NO_ERRORS: FormErrors = {};
const digitsOf = (phone: string) => phone.replace(/\D/g, '');

/** Содержимое окна записи. Состояние живёт, пока окно открыто */
export const RecordModalContent: React.FC<Props> = ({
  initial, editRecord, origin, isMobile, onSaved, onSavedInPlace, onCancel,
}) => {
  const notify = useNotify();
  const [data, setData] = useState(initial);
  // С чем сравнивать, чтобы понять, есть ли несохранённое
  const [baseline, setBaseline] = useState(initial);
  // После печати новая запись уже создана: дальше её правим, а не создаём вторую
  const [record, setRecord] = useState(editRecord);
  const [cars, setCars] = useState<Car[]>([]);
  const [notifyReschedule, setNotifyReschedule] = useState(true);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  // Две быстрые кнопки подряд не создадут две записи: состояние обновится только к следующему кадру
  const busy = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const print = useRecordPrint(record ?? null);
  const { data: servicemen } = useServicemen();
  const { data: companySettings } = useCompanySettings();

  const closed = record?.status === 'CLOSED';
  const dirty = useMemo(() => JSON.stringify(data) !== JSON.stringify(baseline), [data, baseline]);
  // Всё уже сохранено перед печатью
  const savedInPlace = !!record && record !== editRecord && !dirty;
  const rescheduled = !!record && isRescheduled(data, record);
  const errors = showErrors ? formErrors(data, closed) : NO_ERRORS;

  const change = useCallback((patch: Partial<RecordFormData>) => setData(prev => ({ ...prev, ...patch })), []);
  // Значения по умолчанию — не ввод человека: несохранёнными не считаются
  const applyDefaults = useCallback((patch: Partial<RecordFormData>) => {
    setData(prev => ({ ...prev, ...patch }));
    setBaseline(prev => ({ ...prev, ...patch }));
  }, []);

  // ─── Клиент и его машины ──────────────────────────

  const selectClient = useCallback((client: Client) => {
    const clientCars = client.cars || [];
    setCars(clientCars);
    setData(prev => {
      const next = {
        ...prev,
        clientId: client.id,
        clientName: client.name,
        clientPhone: client.phone,
        // Заметка о клиенте — отдельно: примечание записи (в т.ч. от бота) она не заменяет
        clientCardNotes: client.notes,
      };
      const car = carToPreselect(next, clientCars);
      return car ? { ...next, ...carFields(car) } : next;
    });
  }, []);

  const resetClient = useCallback((phone?: string) => {
    setCars([]);
    setData(prev => ({
      ...prev,
      clientId: undefined,
      clientCardNotes: undefined,
      clientPhone: phone ?? '+375 ',
      clientName: '',
      // Машина прежнего клиента новому не подходит; введённая вручную — остаётся
      ...(prev.carId && carFields()),
    }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (editRecord) {
      // Правка: машины клиента — чтобы выбрать другую; не загрузились — остаётся машина записи
      setCars([editRecord.car]);
      clientsApi.getById(editRecord.clientId)
        .then(client => {
          if (cancelled) return;
          setCars(client.cars?.length ? client.cars : [editRecord.car]);
          applyDefaults({ clientCardNotes: client.notes });
        })
        .catch(() => undefined);
    } else if (!initial.clientId && digitsOf(initial.clientPhone).length >= 12) {
      // Окно открыли с готовым номером (заявка, звонок): клиент с ним уже есть — выбираем его,
      // чтобы были видны его машины и не завёлся дубль. Молча: это подсказка
      clientsApi.searchByPhone(initial.clientPhone)
        .then(found => {
          const match = found.find(c => digitsOf(c.phone) === digitsOf(initial.clientPhone));
          if (match && !cancelled) selectClient(match);
        })
        .catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Значения по умолчанию ────────────────────────

  useEffect(() => {
    if (data.receptionist) return;
    const def = servicemen?.find(s => s.isReceptionist && s.isDefault && !s.isDismissed);
    if (def) applyDefaults({ receptionist: def.name });
  }, [servicemen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Юрлицу сразу нужны гарантия на работу и наш подписант (директор) — они печатаются в договоре
  useEffect(() => {
    if (!data.isLegalEntity) return;
    if (!data.legalWarranty) applyDefaults({ legalWarranty: DEFAULT_WARRANTY });
    const director = companySettings && !data.executorSignatoryName && signatoryFields('director', companySettings);
    if (director) applyDefaults(director);
  }, [data.isLegalEntity, companySettings]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Сохранение и печать ──────────────────────────

  const validate = (): boolean => {
    const found = formErrors(data, closed);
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

  const handleSubmit = async () => {
    if (savedInPlace) {
      onCancel();
      return;
    }
    if (!await persist()) return;
    if (!closed) notify.success(record ? 'Запись обновлена' : 'Запись создана');
    onSaved();
  };

  const handlePrint = async (kind: DocumentKind) => {
    if (record && !dirty) {
      await print.print(kind, record);
      return;
    }
    const saved = await persist();
    if (!saved) return;
    const fresh = { ...recordToFormData(saved), clientCardNotes: data.clientCardNotes };
    setRecord(saved);
    setData(fresh);
    setBaseline(fresh);
    setShowErrors(false);
    setCars(prev => (prev.some(c => c.id === saved.carId)
      ? prev.map(c => (c.id === saved.carId ? saved.car : c))
      : [...prev, saved.car]));
    onSavedInPlace();
    notify.success(record ? 'Запись обновлена' : 'Запись создана');
    await print.print(kind, saved);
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
          <ServicesBlock data={data} errors={errors} onChange={change} closed={closed} />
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
          // Закрытую сделку после правки сначала пересохраняют в окне закрытия — печать из её карточки
          onPrint={closed ? undefined : kind => { void handlePrint(kind); }}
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

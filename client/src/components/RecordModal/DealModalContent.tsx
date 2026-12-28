import React, { useCallback, useRef, useState } from 'react';
import { Form } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { recordsApi } from '@/api/records.api';
import { useAllServicemen, useEquipment, useServiceCategories } from '@/hooks/useReferenceData';
import { useNotify } from '@/hooks/useNotify';
import { useAuthStore } from '@/store/authStore';
import { Record as CrmRecord } from '@/types';
import { hasStaffAndCash } from '@/utils/roles';
import { UNSAVED_CLASS } from '@/utils/unsavedInput';
import { loadPrintData } from '../RecordDetailModal/printData';
import { printDealAct } from '../RecordDetailModal/useRecordPrint';
import {
  ActLine, correctedActRecord, dealErrors, dealFormData, DealForm, dealPayload, dealPayment, draftRecord, initialDeal,
} from './deal';
import { saveClient } from './saveRecord';
import { useRecordForm } from './useRecordForm';
import { Block } from './parts/Block';
import { CarBlock } from './parts/CarBlock';
import { ClientBlock } from './parts/ClientBlock';
import { CorrectedActModal } from './parts/CorrectedActModal';
import { DealFields } from './parts/DealFields';
import { ExtraFields } from './parts/ExtraFields';
import { LegalBlock } from './parts/LegalBlock';
import { PaymentFields } from './parts/PaymentFields';
import { ScheduleFields } from './parts/ScheduleFields';
import { ServicesBlock } from './parts/ServicesBlock';
import { SummaryPanel } from './parts/SummaryPanel';
import { VisitSummary } from './parts/VisitSummary';
import styles from './RecordModal.module.scss';

interface Props {
  record: CrmRecord;
  isMobile: boolean;
  onSaved: (record: CrmRecord) => void;
  onCancel: () => void;
}

/**
 * Окно сделки — то же окно записи, но для закрытия: клиент и машина свёрнуты, незаполненное подсвечено
 * сразу. Оно же открывается по «Редактировать» у закрытой сделки
 */
export const DealModalContent: React.FC<Props> = ({ record, isMobile, onSaved, onCancel }) => {
  const notify = useNotify();
  const queryClient = useQueryClient();
  // В облегчённом режиме (после тревожной кнопки) источников и сотрудников нет, оплата — только по РС
  const withCash = hasStaffAndCash(useAuthStore(s => s.user));
  const { data: servicemen } = useAllServicemen();
  const { data: categories } = useServiceCategories();
  const { data: equipment } = useEquipment();

  const [initial] = useState(() => dealFormData(record));
  const { data, cars, dirty, change, selectClient, resetClient } = useRecordForm(initial, record);
  const [startDeal] = useState(() => initialDeal(record));
  const [deal, setDeal] = useState<DealForm>(startDeal);
  const [visitOpen, setVisitOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actRecord, setActRecord] = useState<ReturnType<typeof draftRecord> | null>(null);
  const [actPrinting, setActPrinting] = useState(false);
  const busy = useRef(false);
  const formRef = useRef<HTMLDivElement>(null);

  const changeDeal = useCallback((patch: Partial<DealForm>) => setDeal(prev => ({ ...prev, ...patch })), []);

  const closed = record.status === 'CLOSED';
  const hasEmployees = (servicemen ?? []).some(s => s.isPerformer && !s.isDismissed);
  const errors = dealErrors(data, record, deal, { closed, withCash, hasEmployees });
  const payment = dealPayment(data.services, deal, data.isLegalEntity);
  const unsaved = dirty || JSON.stringify(deal) !== JSON.stringify(startDeal);

  const showMissing = () => {
    formRef.current?.querySelector('[data-invalid]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const handleSubmit = async () => {
    if (busy.current) return;
    if (errors.names.length > 0) {
      notify.warning('Заполните обязательные поля', `Не хватает: ${errors.names.join(', ')}`);
      showMissing();
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      await saveClient(data, record);
      onSaved(await recordsApi.close(record.id, dealPayload(data, record, deal, withCash)));
    } catch (e: unknown) {
      notify.error(e, closed ? 'Не удалось сохранить сделку' : 'Не удалось закрыть сделку');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const openCorrectedAct = () => setActRecord(
    draftRecord(data, record, deal, (categories ?? []).flatMap(c => c.services), equipment ?? []),
  );

  const printCorrectedAct = async (lines: ActLine[]) => {
    if (!actRecord) return;
    setActPrinting(true);
    try {
      printDealAct(correctedActRecord(actRecord, lines), await loadPrintData(queryClient));
      setActRecord(null);
    } catch (e) {
      notify.error(e, 'Не удалось распечатать акт');
    } finally {
      setActPrinting(false);
    }
  };

  const paymentFields = withCash && (
    <PaymentFields payment={payment} deal={deal} onChange={changeDeal} errors={errors} onCorrectAct={openCorrectedAct} />
  );

  return (
    <>
      <div ref={formRef} className={styles.root}>
        <Form layout="vertical" className={`${styles.body} ${unsaved ? UNSAVED_CLASS : ''}`}>
          <div className={styles.content}>
            {visitOpen ? (
              <>
                <ClientBlock
                  data={data}
                  errors={errors.form}
                  onChange={change}
                  editing
                  onSelectClient={selectClient}
                  onResetClient={resetClient}
                />
                {data.isLegalEntity && <LegalBlock data={data} errors={errors.form} onChange={change} hideWarranty />}
                <CarBlock data={data} errors={errors.form} onChange={change} cars={cars} />
                <ScheduleFields data={data} errors={errors.form} onChange={change} hideServiceman />
                <ExtraFields data={data} onChange={change} withSource={false} />
              </>
            ) : <VisitSummary data={data} onEdit={() => setVisitOpen(true)} />}
            <ServicesBlock data={data} errors={errors.form} onChange={change} deal={{ closed, errors }} />
            <DealFields
              data={data}
              onChange={change}
              deal={deal}
              onChangeDeal={changeDeal}
              errors={errors}
              sourceRequired={!closed}
            />
            {isMobile && paymentFields && <Block title="Оплата">{paymentFields}</Block>}
          </div>
          <SummaryPanel
            data={data}
            isMobile={isMobile}
            saving={saving}
            printing={false}
            submitLabel={closed ? 'Сохранить' : 'Закрыть сделку'}
            onSubmit={() => { void handleSubmit(); }}
            onCancel={onCancel}
            payment={paymentFields}
            missing={{ names: errors.names, onShow: showMissing }}
          />
        </Form>
      </div>
      <CorrectedActModal
        record={actRecord}
        cashAmount={payment.rubles - (deal.split?.card ?? 0)}
        cardAmount={deal.split?.card ?? 0}
        loading={actPrinting}
        onCancel={() => setActRecord(null)}
        onPrint={lines => { void printCorrectedAct(lines); }}
      />
    </>
  );
};

import React, { useLayoutEffect, useState } from 'react';
import { Modal, Grid } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { RecordOrigin } from '@/api/records.api';
import { useNotify } from '@/hooks/useNotify';
import { Record as CrmRecord } from '@/types';
import { resetViewportShift } from '@/utils/iosViewport';
import { DealCelebration } from '../DealCelebration';
import { loadPrintData } from '../RecordDetailModal/printData';
import { printDealAct } from '../RecordDetailModal/useRecordPrint';
import { RecordFormData, emptyFormData } from './types';
import { recordToFormData } from './recordForm';
import { DealModalContent } from './DealModalContent';
import { RecordModalContent } from './RecordModalContent';
import styles from './RecordModal.module.scss';

interface Props {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialDate?: string;
  editRecord?: CrmRecord;
  /** Закрыть сделку по активной записи editRecord. Закрытая запись всегда открывается сделкой */
  closing?: boolean;
  /** Новая запись с уже известным клиентом (заявка с сайта): имя и телефон */
  initialClient?: { name: string; phone: string };
  /** Новая запись, заполненная заранее (предложение ИИ-бота): дата, время, услуги */
  initialData?: Partial<RecordFormData>;
  /** Заявка или предложение бота, по которым создаётся запись: одну не оформят дважды */
  origin?: RecordOrigin;
}

/** Окно записи: клиент, авто, визит и услуги на одном экране, итог всегда виден. Оно же закрывает сделку */
export const RecordModal: React.FC<Props> = ({
  open, onClose, onSuccess, initialDate, editRecord, closing = false, initialClient, initialData, origin,
}) => {
  const isMobile = !Grid.useBreakpoint().md;
  const notify = useNotify();
  const queryClient = useQueryClient();
  // Сумма и автомобиль для анимации закрытия; null — анимации нет
  const [celebration, setCelebration] = useState<{ amount: number; caption: string } | null>(null);
  const deal = !!editRecord && (closing || editRecord.status === 'CLOSED');
  // Запись сохранили, окно осталось открытым — список обновим, когда его закроют
  const [savedInPlace, setSavedInPlace] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    setSavedInPlace(false);
    // Экран мог остаться сдвинутым после клавиатуры — тогда крестик уехал бы под статус-бар
    resetViewportShift();
  }, [open]);

  const handleClose = () => {
    if (savedInPlace) onSuccess();
    onClose();
  };

  const handleSaved = () => {
    onSuccess();
    onClose();
  };

  // Сделку закрыли впервые — анимация, потом карточка закрывается и печатается акт
  const celebrate = (saved: CrmRecord) => {
    const printData = loadPrintData(queryClient);
    // Ошибку покажем, когда дойдёт до печати
    printData.catch(() => undefined);
    onClose();
    setCelebration({ amount: saved.deal?.finalPrice ?? 0, caption: `${saved.car.brand} ${saved.car.model}` });
    setTimeout(onSuccess, 2100);
    setTimeout(() => {
      printData
        .then(data => printDealAct(saved, data))
        .catch(e => notify.error(e, 'Сделка закрыта, но акт не распечатан — его можно напечатать из карточки'));
    }, 2400);
  };

  const handleDealSaved = (saved: CrmRecord) => {
    if (editRecord?.status !== 'CLOSED') {
      celebrate(saved);
      return;
    }
    notify.toast.success('Сделка сохранена');
    handleSaved();
  };

  const title = !editRecord ? (savedInPlace ? 'Запись создана' : 'Новая запись') : !deal ? 'Редактировать запись' : editRecord.status === 'CLOSED' ? 'Сделка' : 'Закрыть сделку';

  return (
    <>
      {celebration && (
        <DealCelebration amount={celebration.amount} caption={celebration.caption} onDone={() => setCelebration(null)} />
      )}
      <Modal
        open={open}
        onCancel={handleClose}
        maskClosable={false}
        keyboard={false}
        title={title}
        width={1040}
        centered={!isMobile}
        footer={null}
        transitionName={isMobile ? '' : undefined}
        maskTransitionName={isMobile ? '' : undefined}
        className={styles.modal}
        classNames={{
          wrapper: styles.modalWrap,
          content: styles.modalContent,
          body: styles.modalBody,
        }}
        destroyOnHidden
      >
        {deal && editRecord ? (
          <DealModalContent record={editRecord} isMobile={isMobile} onSaved={handleDealSaved} onCancel={onClose} />
        ) : (
          <RecordModalContent
            initial={editRecord ? recordToFormData(editRecord) : {
              ...emptyFormData,
              date: initialDate || '',
              ...(initialClient && { clientName: initialClient.name, clientPhone: initialClient.phone }),
              ...initialData,
            }}
            editRecord={editRecord}
            origin={origin}
            isMobile={isMobile}
            onSaved={handleSaved}
            onSavedInPlace={() => setSavedInPlace(true)}
            onCancel={handleClose}
          />
        )}
      </Modal>
    </>
  );
};

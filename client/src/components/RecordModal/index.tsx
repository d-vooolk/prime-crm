import React, { useLayoutEffect, useRef } from 'react';
import { Modal, Grid } from 'antd';
import { RecordOrigin } from '@/api/records.api';
import { Record as CrmRecord } from '@/types';
import { resetViewportShift } from '@/utils/iosViewport';
import { RecordFormData, emptyFormData } from './types';
import { recordToFormData } from './recordForm';
import { RecordModalContent } from './RecordModalContent';
import styles from './RecordModal.module.scss';

interface Props {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialDate?: string;
  editRecord?: CrmRecord;
  onSavedClosed?: () => void;
  /** Новая запись с уже известным клиентом (заявка с сайта): имя и телефон */
  initialClient?: { name: string; phone: string };
  /** Новая запись, заполненная заранее (предложение ИИ-бота): дата, время, услуги */
  initialData?: Partial<RecordFormData>;
  /** Заявка или предложение бота, по которым создаётся запись: одну не оформят дважды */
  origin?: RecordOrigin;
}

/** Окно записи: клиент, авто, визит и услуги на одном экране, итог всегда виден */
export const RecordModal: React.FC<Props> = ({
  open, onClose, onSuccess, initialDate, editRecord, onSavedClosed, initialClient, initialData, origin,
}) => {
  const isMobile = !Grid.useBreakpoint().md;
  // Запись сохранили перед печатью, окно осталось открытым — список обновим, когда его закроют
  const savedInPlace = useRef(false);

  useLayoutEffect(() => {
    if (!open) return;
    savedInPlace.current = false;
    // Экран мог остаться сдвинутым после клавиатуры — тогда крестик уехал бы под статус-бар
    resetViewportShift();
  }, [open]);

  const handleClose = () => {
    if (savedInPlace.current) onSuccess();
    onClose();
  };

  const handleSaved = () => {
    if (editRecord?.status === 'CLOSED' && onSavedClosed) {
      onClose();
      onSavedClosed();
      return;
    }
    onSuccess();
    onClose();
  };

  return (
    <Modal
      open={open}
      onCancel={handleClose}
      maskClosable={false}
      keyboard={false}
      title={editRecord ? 'Редактировать запись' : 'Новая запись'}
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
        onSavedInPlace={() => { savedInPlace.current = true; }}
        onCancel={handleClose}
      />
    </Modal>
  );
};

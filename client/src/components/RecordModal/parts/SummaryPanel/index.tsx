import React, { useState } from 'react';
import dayjs from 'dayjs';
import { Button } from 'antd';
import { PrinterOutlined } from '@ant-design/icons';
import { formatPrice } from '@/utils/formatters';
import { documentsOf, type DocumentKind } from '../../../RecordDetailModal/useRecordPrint';
import { RecordFormData } from '../../types';
import { formatHoursMinutes, servicesTotals } from '../../calc';
import styles from './SummaryPanel.module.scss';

interface Props {
  data: RecordFormData;
  isMobile: boolean;
  saving: boolean;
  printing: boolean;
  submitLabel: string;
  onSubmit: () => void;
  /** Не задано — отменять нечего, всё уже сохранено */
  onCancel?: () => void;
  /** Печать документов; не задано — печатать нельзя (закрытая сделка — из карточки записи) */
  onPrint?: (kind: DocumentKind) => void;
  /** Перед печатью запись сохранится */
  printSaves?: boolean;
  /** Оплата сделки — между суммами и кнопками; на телефоне она среди блоков окна */
  payment?: React.ReactNode;
  /** Сколько ещё указать, чтобы закрыть сделку; нажатие ведёт к первому */
  missing?: { names: string[]; onShow: () => void };
}

/** Итог записи: на компьютере — колонка справа, на телефоне — сумма и кнопка внизу */
export const SummaryPanel: React.FC<Props> = ({
  data, isMobile, saving, printing, submitLabel, onSubmit, onCancel, onPrint, printSaves = false, payment, missing,
}) => {
  const { total, totalTime, totalPrepaid, remaining } = servicesTotals(data.services);
  const [failedPhoto, setFailedPhoto] = useState('');
  const submit = (
    <Button type="primary" size="large" loading={saving} disabled={printing} onClick={onSubmit}>{submitLabel}</Button>
  );

  const missingButton = missing && missing.names.length > 0 && (
    <button type="button" className={styles.missing} title={missing.names.join(', ')} onClick={missing.onShow}>
      Осталось указать: {missing.names.length}
    </button>
  );

  if (isMobile) {
    return (
      <div className={styles.mobile}>
        <div>
          <div className={styles.total}>{formatPrice(total)}</div>
          {totalPrepaid > 0 && <div className={styles.muted}>остаток {formatPrice(remaining)}</div>}
          {missingButton}
        </div>
        {submit}
      </div>
    );
  }

  const photo = data.carGenerationId
    ? `/api/cars/photo/${data.carBrandId}/${data.carModelId}/${data.carGenerationId}`
    : '';
  const car = [data.carBrand, data.carModel].filter(Boolean).join(' ');

  return (
    <aside className={styles.panel}>
      <div className={styles.info}>
        {photo && failedPhoto !== photo && (
          <img key={photo} src={photo} alt="" className={styles.photo} onError={() => setFailedPhoto(photo)} />
        )}
        <div className={styles.when}>
          {data.date ? dayjs(data.date).format('dd, D MMMM') : 'Дата не выбрана'}{data.time && `, ${data.time}`}
        </div>
        {car && <div className={styles.car}>{[car, data.carYear].filter(Boolean).join(', ')}</div>}

        <div className={styles.sums}>
          {totalPrepaid > 0 && (
            <>
              <div className={styles.line}><span>Работы и товары</span><span>{formatPrice(total)}</span></div>
              <div className={styles.line}><span>Предоплата</span><span className={styles.prepaid}>− {formatPrice(totalPrepaid)}</span></div>
            </>
          )}
          <div className={styles.totalLine}>
            <span>{totalPrepaid > 0 ? 'Остаток' : 'Итого'}</span>
            <span className={styles.total}>{formatPrice(remaining)}</span>
          </div>
          {totalTime > 0 && <div className={styles.muted}>Ориентировочно {formatHoursMinutes(totalTime)}</div>}
        </div>
        {payment && <div className={styles.payment}>{payment}</div>}
      </div>

      <div className={styles.actions}>
        {onPrint && (
          <div className={styles.documents}>
            <div className={styles.documentButtons}>
              {documentsOf(!!data.isLegalEntity).map(d => (
                <Button key={d.kind} icon={<PrinterOutlined />} loading={printing} disabled={saving} onClick={() => onPrint(d.kind)}>
                  {d.label}
                </Button>
              ))}
            </div>
            {printSaves && <div className={styles.muted}>Перед печатью запись сохранится</div>}
          </div>
        )}
        {missingButton}
        {submit}
        {onCancel && <Button onClick={onCancel} disabled={saving || printing}>Отмена</Button>}
      </div>
    </aside>
  );
};

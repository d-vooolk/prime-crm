import React from 'react';
import { Button } from 'antd';
import dayjs from 'dayjs';
import type { RecordFormData } from '../../types';
import styles from './VisitSummary.module.scss';

interface Props {
  data: RecordFormData;
  onEdit: () => void;
}

/** Окно сделки: клиент, машина и визит уже известны — одной строкой, поля открываются по «Изменить» */
export const VisitSummary: React.FC<Props> = ({ data, onEdit }) => {
  const person = data.isLegalEntity && data.legalCompanyName ? `${data.legalCompanyName} · ${data.clientName}` : data.clientName;
  const car = [`${data.carBrand} ${data.carModel}`, data.carYear, data.carPlateNumber].filter(Boolean).join(', ');
  return (
    <section className={styles.summary}>
      <div className={styles.text}>
        <div className={styles.name}>{person}</div>
        <div className={styles.meta}>{[data.clientPhone, car, dayjs(data.date).format('DD.MM.YYYY')].filter(Boolean).join(' · ')}</div>
      </div>
      <Button size="small" onClick={onEdit}>Изменить</Button>
    </section>
  );
};

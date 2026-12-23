import React, { useState } from 'react';
import cn from 'classnames';
import dayjs from 'dayjs';
import { Switch } from 'antd';
import { CheckOutlined, UndoOutlined } from '@ant-design/icons';
import { recordsApi } from '@/api/records.api';
import { useNotify } from '@/hooks/useNotify';
import { RecordStage, recordStage, STAGE_LABELS } from '@/utils/records';
import type { Record } from '@/types';
import styles from './RecordHero.module.scss';

interface Props {
  record: Record;
  /** Показать «Скрыть сумму» — менеджеру и выше у активной записи (в итоги расписания входят только они) */
  canHideSum: boolean;
  onSaved: (record: Record) => void;
}

// Имена классов — без заглавных подряд: сборка приводит их к camelCase, и statusCLOSED стал бы statusClosed
const STAGE_CLASS: { [K in RecordStage]: string } = {
  ACTIVE: styles.statusActive,
  READY: styles.statusReady,
  CLOSED: styles.statusClosed,
  CANCELLED: styles.statusCancelled,
};

/**
 * Шапка карточки записи: фото выбранного авто на фоне, как первый экран страницы записи для клиента.
 * Нет поколения или фото не загрузилось — фирменный графитово-салатовый фон.
 */
export const RecordHero: React.FC<Props> = ({ record: r, canHideSum, onSaved }) => {
  const notify = useNotify();
  const [saving, setSaving] = useState(false);
  const [readySaving, setReadySaving] = useState(false);
  const [photoState, setPhotoState] = useState<'loading' | 'ready' | 'error'>('loading');
  const photoUrl = r.car.generationId
    ? `/api/cars/photo/${r.car.brandId}/${r.car.modelId}/${r.car.generationId}`
    : null;
  const showPhoto = !!photoUrl && photoState !== 'error';
  const details = [r.car.generationName, r.car.year, r.car.plateNumber].filter(Boolean).join(' · ');
  const stage = recordStage(r);
  const isReady = stage === 'READY';
  const when = dayjs(r.scheduledAt);

  const toggleSum = async (sumHidden: boolean) => {
    setSaving(true);
    try {
      onSaved(await recordsApi.setSumHidden(r.id, sumHidden));
    } catch (e) {
      notify.error(e, 'Не удалось изменить «Скрыть сумму»');
    } finally {
      setSaving(false);
    }
  };

  const toggleReady = async () => {
    setReadySaving(true);
    try {
      onSaved(await recordsApi.setReady(r.id, !isReady));
    } catch (e) {
      notify.error(e, 'Не удалось изменить «Готов к выдаче»');
    } finally {
      setReadySaving(false);
    }
  };

  return (
    <div className={cn(styles.hero, { [styles.withPhoto]: showPhoto })}>
      <div className={styles.backdrop} />
      {showPhoto && (
        <img
          className={cn(styles.photo, { [styles.photoReady]: photoState === 'ready' })}
          src={photoUrl}
          alt=""
          onLoad={() => setPhotoState('ready')}
          onError={() => setPhotoState('error')}
        />
      )}
      <div className={styles.shade} />

      <div className={styles.top}>
        <span className={styles.number}>Запись #{r.id.slice(-8).toUpperCase()}</span>
        <span className={cn(styles.status, STAGE_CLASS[stage])}>{STAGE_LABELS[stage]}</span>
        {canHideSum && (
          <label className={styles.hideSum} title="Сумма записи не войдёт в итоги расписания. На кассу и выручку не влияет">
            Скрыть сумму
            <Switch size="small" checked={!!r.sumHidden} loading={saving} onChange={toggleSum} />
          </label>
        )}
        {r.status === 'ACTIVE' && (
          <button
            type="button"
            className={cn(styles.ready, { [styles.readyOn]: isReady })}
            disabled={readySaving}
            onClick={toggleReady}
            title={isReady ? 'Снять отметку «Готов к выдаче» — вернуть в работу' : 'Авто сделано, клиент ещё не приехал'}
          >
            {isReady ? <UndoOutlined /> : <CheckOutlined />}
            {isReady ? 'В работу' : 'Готов к выдаче'}
          </button>
        )}
      </div>

      <div className={styles.bottom}>
        <div className={styles.when}>
          <span className={styles.whenDay}>{when.format('dd, D MMMM')}</span>
          <span className={styles.whenTime}>{when.format('HH:mm')}</span>
        </div>
        <div className={styles.car}>
          {r.car.brand} {r.car.model}
        </div>
        {details && <div className={styles.details}>{details}</div>}
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { Button } from 'antd';
import { CalendarOutlined, CloseOutlined, EditOutlined, SendOutlined } from '@ant-design/icons';
import { IgDialogAi, instagramApi } from '@/api/instagram.api';
import { useNotify } from '@/hooks/useNotify';
import { formatPrice } from '@/utils/formatters';
import { bookingLine } from '../direct.utils';
import styles from './AiDraftPanel.module.scss';

interface Props {
  igUserId: string;
  ai: IgDialogAi;
  /** Отправка запрещена (окно закрыто, не настроено) — черновик можно только вставить */
  sendDisabled: boolean;
  onInsert: (text: string) => void;
  onSend: (text: string) => Promise<boolean>;
  onChanged: () => void;
}

/**
 * Черновик нейросети над полем ввода: «Отправить» как есть, «Вставить» в поле — поправить
 * перед отправкой. Предложенная запись создаётся в «Согласовании» только по кнопке
 */
export const AiDraftPanel: React.FC<Props> = ({ igUserId, ai, sendDisabled, onInsert, onSend, onChanged }) => {
  const notify = useNotify();
  const [busy, setBusy] = useState<'send' | 'booking' | 'dismiss' | null>(null);
  if (!ai.draft && !ai.draftNote && !ai.draftBooking) return null;

  const act = async (kind: 'send' | 'booking' | 'dismiss', action: () => Promise<unknown>, error: string) => {
    setBusy(kind);
    try {
      await action();
      onChanged();
    } catch (e) {
      notify.error(e, error);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <span className={styles.title}>Черновик ответа</span>
        <Button
          type="text"
          size="small"
          icon={<CloseOutlined />}
          loading={busy === 'dismiss'}
          onClick={() => act('dismiss', () => instagramApi.aiDismiss(igUserId), 'Не удалось убрать черновик')}
          aria-label="Убрать черновик"
        />
      </div>
      {ai.draftNote && <div className={styles.note}>{ai.draftNote}</div>}
      {ai.draft && <div className={styles.text}>{ai.draft}</div>}
      {ai.draftBooking && (
        <div className={styles.booking}>
          <CalendarOutlined />
          <span>
            {bookingLine(ai.draftBooking)}
            {ai.draftBooking.amount > 0 && ` · ~${formatPrice(ai.draftBooking.amount)}`}
          </span>
        </div>
      )}
      <div className={styles.actions}>
        {ai.draft && (
          <>
            <Button size="small" icon={<EditOutlined />} onClick={() => onInsert(ai.draft!)}>Вставить</Button>
            <Button
              size="small"
              type="primary"
              icon={<SendOutlined />}
              disabled={sendDisabled}
              loading={busy === 'send'}
              onClick={() => act('send', () => onSend(ai.draft!), 'Сообщение не отправлено')}
            >
              Отправить
            </Button>
          </>
        )}
        {ai.draftBooking && (
          <Button
            size="small"
            icon={<CalendarOutlined />}
            loading={busy === 'booking'}
            onClick={() => act('booking', async () => {
              await instagramApi.aiBooking(igUserId);
              notify.toast.success('Запись отправлена в «Согласование»');
            }, 'Не удалось создать запись')}
          >
            В согласование
          </Button>
        )}
      </div>
    </div>
  );
};

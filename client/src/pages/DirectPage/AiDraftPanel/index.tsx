import React, { useState } from 'react';
import { Button } from 'antd';
import { CalendarOutlined, CloseOutlined, EditOutlined, SendOutlined } from '@ant-design/icons';
import { IgDialogAi, IgDraftPart, instagramApi } from '@/api/instagram.api';
import { useNotify } from '@/hooks/useNotify';
import { useInvalidateBooking } from '@/hooks/useBooking';
import { formatPrice } from '@/utils/formatters';
import { bookingLine } from '../direct.utils';
import styles from './AiDraftPanel.module.scss';

interface Props {
  igUserId: string;
  ai: IgDialogAi;
  /** Отправка запрещена (окно закрыто, не настроено) — черновик можно только вставить */
  sendDisabled: boolean;
  onInsert: (text: string) => void;
  /** Каждая часть — отдельным сообщением, по очереди; часть с паузой — позже */
  onSend: (parts: IgDraftPart[]) => Promise<void>;
  onChanged: () => void;
}

/**
 * Черновик нейросети над полем ввода: «Отправить» как есть (части — отдельными сообщениями), «Вставить»
 * в поле — поправить перед отправкой, одним сообщением. Предложенная запись уходит в «Согласование» вместе с
 * «Отправить» (бот уже написал клиенту «Записал вас») или отдельно кнопкой «В согласование»
 */
export const AiDraftPanel: React.FC<Props> = ({ igUserId, ai, sendDisabled, onInsert, onSend, onChanged }) => {
  const notify = useNotify();
  // Своя запись сразу видна в «Согласовании» и на бейдже меню, не дожидаясь события сервера
  const invalidateBooking = useInvalidateBooking();
  const [busy, setBusy] = useState<'send' | 'booking' | 'dismiss' | null>(null);
  const parts = ai.draftParts;
  const bookings = ai.draftBookings;
  const savedText = bookings.length > 1 ? 'Записи отправлены в «Согласование»' : 'Запись отправлена в «Согласование»';
  const hasDraft = parts.length > 0;
  if (!hasDraft && !ai.draftNote && !bookings.length) return null;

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
      {hasDraft && (
        <div className={styles.parts}>
          {parts.map((part, i) => (
            <div key={i}>
              {part.delayMs > 0 && <div className={styles.delay}>через {Math.round(part.delayMs / 1000)} с, если клиент не ответит</div>}
              <div className={styles.text}>{part.text}</div>
            </div>
          ))}
        </div>
      )}
      {bookings.map((b, i) => (
        <div key={i} className={styles.booking}>
          <CalendarOutlined />
          <span>
            {bookingLine(b)}
            {b.amount > 0 && ` · ~${formatPrice(b.amount)}`}
          </span>
        </div>
      ))}
      <div className={styles.actions}>
        {hasDraft && (
          <>
            <Button size="small" icon={<EditOutlined />} onClick={() => onInsert(parts.map(p => p.text).join('\n\n'))}>Вставить</Button>
            <Button
              size="small"
              type="primary"
              icon={<SendOutlined />}
              disabled={sendDisabled}
              loading={busy === 'send'}
              onClick={() => act('send', async () => {
                // Сначала запись: не легла (день заняли) — «Записал вас» клиенту не уходит
                if (bookings.length) {
                  await instagramApi.aiBooking(igUserId);
                  invalidateBooking();
                  notify.toast.success(savedText);
                }
                await onSend(parts);
              }, bookings.length ? 'Запись не создана, сообщение не отправлено' : 'Сообщение не отправлено')}
            >
              {bookings.length ? 'Отправить и записать' : 'Отправить'}
            </Button>
          </>
        )}
        {bookings.length > 0 && (
          <Button
            size="small"
            icon={<CalendarOutlined />}
            loading={busy === 'booking'}
            onClick={() => act('booking', async () => {
              await instagramApi.aiBooking(igUserId);
              invalidateBooking();
              notify.toast.success(savedText);
            }, 'Не удалось создать запись')}
          >
            В согласование
          </Button>
        )}
      </div>
    </div>
  );
};

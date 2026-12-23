import React, { useState } from 'react';
import { Button, Empty, Spin } from 'antd';
import { CalendarOutlined, CheckOutlined } from '@ant-design/icons';
import { Callback, telephonyApi } from '@/api/telephony.api';
import { CallButton } from '@/components/CallButton';
import { MessengerLinks } from '@/components/MessengerLinks';
import { LoadError } from '@/components/Shared/LoadError';
import { useCallbacks, useInvalidateCalls } from '@/hooks/useTelephony';
import { useNotify } from '@/hooks/useNotify';
import { formatCallPhone } from '@/utils/calls';
import { formatDateTime, plural } from '@/utils/formatters';
import type { CallToRecord } from '../index';
import page from '../CallsPage.module.scss';
import styles from './CallbacksTab.module.scss';

interface Props {
  onRecord: (call: CallToRecord) => void;
  onOpenClient: (clientId: string) => void;
}

/** Кому перезвонить: один клиент — одна карточка, после разговора она исчезает сама */
export const CallbacksTab: React.FC<Props> = ({ onRecord, onOpenClient }) => {
  const { data = [], isLoading, isError, error, refetch } = useCallbacks();
  const invalidate = useInvalidateCalls();
  const notify = useNotify();
  const [busy, setBusy] = useState<string | null>(null);

  const handle = async (c: Callback) => {
    setBusy(c.phone);
    try {
      await telephonyApi.handle(c.phone, c.lastMissedAt);
      await invalidate();
    } catch (e) {
      notify.error(e, 'Не удалось отметить звонок');
    } finally {
      setBusy(null);
    }
  };

  if (isError) return <LoadError title="Не удалось загрузить пропущенные" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <div className={page.loader}><Spin /></div>;
  if (!data.length) return <Empty className={page.empty} description="Всем перезвонили" />;

  return (
    <div className={styles.list}>
      {data.map(c => (
        <article key={c.phone} className={styles.card}>
          <div className={styles.top}>
            {c.client ? (
              <button type="button" className={styles.name} onClick={() => onOpenClient(c.client!.id)}>{c.client.name}</button>
            ) : (
              <span className={styles.name}>{formatCallPhone(c.phone)}</span>
            )}
            <span className={styles.muted}>{formatDateTime(c.lastMissedAt)}</span>
          </div>
          <div className={styles.phone}>
            {c.client && formatCallPhone(c.phone)}
            {c.client?.car && <span className={styles.muted}>{c.client.car}</span>}
            <MessengerLinks phone={c.phone} withCall={false} />
          </div>
          <div className={styles.meta}>
            {[
              `${c.missedCount} ${plural(c.missedCount, ['пропущенный', 'пропущенных', 'пропущенных'])}`,
              c.attempts > 0 && `не дозвонились: ${c.attempts}`,
              c.lineName && `номер: ${c.lineName}`,
              !c.client && 'нового номера нет в базе',
            ].filter(Boolean).join(' · ')}
          </div>
          <div className={styles.actions}>
            <Button type="text" icon={<CheckOutlined />} loading={busy === c.phone} onClick={() => handle(c)}>Разобрано</Button>
            <Button
              icon={<CalendarOutlined />}
              onClick={() => onRecord({ phone: c.phone, name: c.client?.name, clientSourceId: c.clientSourceId, missedUntil: c.lastMissedAt })}
            >
              Записать
            </Button>
            <CallButton phone={c.phone} type="primary" />
          </div>
        </article>
      ))}
    </div>
  );
};

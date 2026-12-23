import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Segmented } from 'antd';
import dayjs from 'dayjs';
import { ClientHistoryDrawer } from '@/components/ClientHistoryDrawer';
import { RecordModal } from '@/components/RecordModal';
import { telephonyApi } from '@/api/telephony.api';
import { useCallbacksCount, useInvalidateCalls } from '@/hooks/useTelephony';
import { formatCallPhone } from '@/utils/calls';
import { CallbacksTab } from './CallbacksTab';
import { HistoryTab } from './HistoryTab';
import { CallsAnalytics } from './CallsAnalytics';
import { BlacklistTab } from './BlacklistTab';
import { MyLine } from './MyLine';
import styles from './CallsPage.module.scss';

type Tab = 'callbacks' | 'history' | 'analytics' | 'blacklist';

/** По какому звонку оформляют запись */
export interface CallToRecord {
  phone: string;
  name?: string;
  clientSourceId?: string | null;
  /** Из «Перезвонить»: клиента записали — пропущенные до этого времени разобраны */
  missedUntil?: string;
}

/** Звонки через виртуальную АТС (менеджер и выше). Раздел есть, пока АТС включена в настройках */
export const CallsPage: React.FC = () => {
  const [tab, setTab] = useState<Tab>('callbacks');
  const { data: count = 0 } = useCallbacksCount(true);
  const [recording, setRecording] = useState<CallToRecord | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const navigate = useNavigate();
  const invalidate = useInvalidateCalls();

  const closeCallback = (call: CallToRecord | null) => {
    if (!call?.missedUntil) return;
    // Запись уже создана: не отметилось — останется кнопка «Разобрано»
    telephonyApi.handle(call.phone, call.missedUntil).then(invalidate).catch(() => undefined);
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>Звонки</h1>
        <MyLine />
      </div>
      <div className={styles.tabs}>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'callbacks', label: count > 0 ? `Перезвонить · ${count}` : 'Перезвонить' },
            { value: 'history', label: 'История' },
            { value: 'analytics', label: 'Аналитика' },
            { value: 'blacklist', label: 'Чёрный список' },
          ]}
        />
      </div>

      {tab === 'callbacks' && <CallbacksTab onRecord={setRecording} onOpenClient={setClientId} />}
      {tab === 'history' && <HistoryTab onRecord={setRecording} onOpenClient={setClientId} />}
      {tab === 'analytics' && <CallsAnalytics />}
      {tab === 'blacklist' && <BlacklistTab />}

      <RecordModal
        open={!!recording}
        onClose={() => setRecording(null)}
        onSuccess={() => closeCallback(recording)}
        initialDate={dayjs().format('YYYY-MM-DD')}
        initialClient={recording ? { name: recording.name ?? '', phone: formatCallPhone(recording.phone) } : undefined}
        initialData={recording?.clientSourceId ? { clientSourceId: recording.clientSourceId } : undefined}
      />
      <ClientHistoryDrawer
        clientId={clientId}
        open={!!clientId}
        onClose={() => setClientId(null)}
        onOpenRecord={id => navigate(`/schedule?record=${id}`)}
      />
    </div>
  );
};

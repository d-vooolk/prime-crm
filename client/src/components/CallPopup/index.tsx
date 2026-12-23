import React, { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from 'antd';
import { CalendarOutlined, CloseOutlined, PhoneFilled, UserOutlined } from '@ant-design/icons';
import cn from 'classnames';
import dayjs from 'dayjs';
import { ActiveCall } from '@/api/telephony.api';
import { useActiveCalls } from '@/hooks/useTelephony';
import { useAuthStore } from '@/store/authStore';
import { canSeeCalls } from '@/utils/roles';
import { formatCallPhone } from '@/utils/calls';
import { formatDate, formatDateTime } from '@/utils/formatters';
import styles from './CallPopup.module.scss';

// Карточка живёт на всех страницах, а окна нужны редко: загружаются по нажатию
const RecordModal = lazy(() => import('@/components/RecordModal').then(m => ({ default: m.RecordModal })));
const ClientHistoryDrawer = lazy(() => import('@/components/ClientHistoryDrawer').then(m => ({ default: m.ClientHistoryDrawer })));

const stateLabel = (c: ActiveCall) => {
  if (c.direction === 'OUT') return c.state === 'talking' ? 'Разговор' : 'Исходящий звонок';
  return c.state === 'talking' ? 'Разговор' : 'Входящий звонок';
};

/**
 * Карточка звонка поверх любого раздела: кто звонит, машины, ближайшая запись. Остаётся на время
 * разговора — на iPhone её открывают уже после ответа. Закрытая вручную для этого звонка не возвращается
 */
export const CallPopup: React.FC = () => {
  const enabled = canSeeCalls(useAuthStore(s => s.user));
  const { data: calls = [] } = useActiveCalls(enabled);
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState<string[]>([]);
  // Окна живут дольше самого звонка: разговор закончился, а запись ещё оформляют
  const [recording, setRecording] = useState<ActiveCall | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);

  // Открыли хоть раз — окно остаётся, чтобы закрываться с анимацией
  const [used, setUsed] = useState({ record: false, client: false });

  const visible = enabled ? calls.filter(c => !dismissed.includes(c.callId)) : [];
  const dismiss = (id: string) => setDismissed(list => [...list.slice(-20), id]);

  return (
    <>
      {visible.length > 0 && (
        <div className={styles.stack} role="status" aria-live="polite">
          {visible.map(call => {
            const { client } = call;
            return (
              <section key={call.callId} className={styles.card}>
                <div className={styles.head}>
                  <PhoneFilled className={cn(styles.phoneIcon, { [styles.ringing]: call.state === 'ringing' })} />
                  <span className={styles.state}>{stateLabel(call)}{call.lineName && call.direction === 'IN' ? ` · ${call.lineName}` : ''}</span>
                  <Button type="text" size="small" icon={<CloseOutlined />} onClick={() => dismiss(call.callId)} aria-label="Скрыть карточку" />
                </div>
                <div className={styles.name}>{client?.name ?? formatCallPhone(call.phone)}</div>
                {client
                  ? <div className={styles.muted}>{formatCallPhone(call.phone)} · визитов: {client.visits}</div>
                  : <div className={styles.muted}>{call.phone ? 'Номера нет в базе клиентов' : 'Клиент скрыл номер'}</div>}
                {client && client.cars.length > 0 && (
                  <div className={styles.line}>
                    {client.cars.slice(0, 3).map(c => [c.brand, c.model, c.year, c.plateNumber].filter(Boolean).join(' ')).join(', ')}
                    {client.cars.length > 3 && ` и ещё ${client.cars.length - 3}`}
                  </div>
                )}
                {client?.nextRecord && (
                  <button
                    type="button"
                    className={styles.record}
                    onClick={() => navigate(`/schedule?record=${client.nextRecord!.id}`)}
                  >
                    Записан на {formatDateTime(client.nextRecord.scheduledAt)}
                    <span className={styles.muted}>{client.nextRecord.services.join(', ')}</span>
                  </button>
                )}
                {client?.lastVisit && (
                  <div className={styles.line}>
                    Последний визит {formatDate(client.lastVisit.scheduledAt)}: {client.lastVisit.services.join(', ') || client.lastVisit.car}
                  </div>
                )}
                {client?.notes && <div className={styles.notes}>{client.notes}</div>}
                <div className={styles.actions}>
                  {client && <Button icon={<UserOutlined />} onClick={() => { setUsed(u => ({ ...u, client: true })); setClientId(client.id); }}>Клиент</Button>}
                  <Button type="primary" icon={<CalendarOutlined />} onClick={() => { setUsed(u => ({ ...u, record: true })); setRecording(call); }}>Записать</Button>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Suspense fallback={null}>
        {used.record && (
          <RecordModal
            open={!!recording}
            onClose={() => setRecording(null)}
            onSuccess={() => undefined}
            initialDate={dayjs().format('YYYY-MM-DD')}
            initialClient={recording ? { name: recording.client?.name ?? '', phone: recording.phone ? formatCallPhone(recording.phone) : '' } : undefined}
            initialData={recording?.clientSourceId ? { clientSourceId: recording.clientSourceId } : undefined}
          />
        )}
        {used.client && (
          <ClientHistoryDrawer
            clientId={clientId}
            open={!!clientId}
            onClose={() => setClientId(null)}
            onOpenRecord={id => { setClientId(null); navigate(`/schedule?record=${id}`); }}
          />
        )}
      </Suspense>
    </>
  );
};

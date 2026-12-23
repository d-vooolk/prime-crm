import React from 'react';
import { Button, Collapse, Tag } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, CloseOutlined, RobotOutlined, StarFilled } from '@ant-design/icons';
import cn from 'classnames';
import { PhoneCall, telephonyApi } from '@/api/telephony.api';
import { MessengerLinks } from '@/components/MessengerLinks';
import { useInvalidateCalls } from '@/hooks/useTelephony';
import { useNotify } from '@/hooks/useNotify';
import { callLabel, formatCallDuration, formatCallPhone } from '@/utils/calls';
import { formatDateTime } from '@/utils/formatters';
import { CallRecording } from './CallRecording';
import styles from './CallsList.module.scss';

interface Props {
  calls: PhoneCall[];
  /** В карточке клиента имя и телефон не нужны — они в шапке */
  compact?: boolean;
  onOpenClient?: (clientId: string) => void;
  /** Кнопки под звонком («Записать», «Заблокировать») */
  actions?: (call: PhoneCall) => React.ReactNode;
}

const CallIcon: React.FC<{ call: PhoneCall }> = ({ call }) => {
  const ok = call.status === 'SUCCESS';
  return (
    <span className={cn(styles.icon, ok ? styles.iconOk : styles.iconFail)}>
      {call.direction === 'OUT' ? <ArrowUpOutlined /> : ok ? <ArrowDownOutlined /> : <CloseOutlined />}
    </span>
  );
};

/** Список звонков: раздел «Звонки» и карточка клиента. Запись и разбор сервер отдаёт только тем, кому можно */
export const CallsList: React.FC<Props> = ({ calls, compact, onOpenClient, actions }) => {
  const notify = useNotify();
  const refresh = useInvalidateCalls();

  const analyze = async (id: string) => {
    try {
      await telephonyApi.analyze(id);
      await refresh();
    } catch (e) {
      notify.error(e, 'Не удалось разобрать разговор');
    }
  };

  return (
    <div className={styles.list}>
      {calls.map(call => {
        const { client } = call;
        const title = client?.name ?? formatCallPhone(call.phone);
        const details = [
          call.staffName,
          call.status === 'SUCCESS' ? `разговор ${formatCallDuration(call.durationSec)}` : null,
          call.direction === 'IN' && call.waitSec > 0 ? `ждал ${formatCallDuration(call.waitSec)}` : null,
          call.lineName && `номер: ${call.lineName}`,
          call.campaign,
        ].filter(Boolean).join(' · ');
        return (
          <article key={call.id} className={styles.call}>
            <CallIcon call={call} />
            <div className={styles.body}>
              <div className={styles.top}>
                {compact ? (
                  <span className={styles.name}>{callLabel(call.direction, call.status)}</span>
                ) : client && onOpenClient ? (
                  <button type="button" className={styles.nameLink} onClick={() => onOpenClient(client.id)}>{title}</button>
                ) : (
                  <span className={styles.name}>{title}</span>
                )}
                <span className={styles.muted}>{formatDateTime(call.startedAt)}</span>
              </div>
              {!compact && (client || call.phone) && (
                <div className={styles.phoneRow}>
                  {client && <span>{formatCallPhone(call.phone)}</span>}
                  {client?.car && <span className={styles.muted}>{client.car}</span>}
                  <MessengerLinks phone={call.phone} />
                </div>
              )}
              <div className={styles.details}>
                {!compact && <Tag color={call.status === 'SUCCESS' ? 'success' : 'error'}>{callLabel(call.direction, call.status)}</Tag>}
                {details}
                {!!call.rating && <span className={styles.rating}><StarFilled /> {call.rating}</span>}
              </div>
              {call.aiSummary && (
                <div className={styles.summary}>
                  {call.aiSummary}
                  {call.aiNextStep && <div className={styles.nextStep}>Дальше: {call.aiNextStep}</div>}
                </div>
              )}
              <div className={styles.actions}>
                {call.hasRecording && <CallRecording callId={call.id} />}
                {call.canAnalyze && call.aiStatus !== 'DONE' && (
                  <Button size="small" icon={<RobotOutlined />} loading={call.aiStatus === 'PENDING'} onClick={() => analyze(call.id)}>
                    {call.aiStatus === 'ERROR' ? 'Разобрать ещё раз' : 'Разобрать'}
                  </Button>
                )}
                {actions?.(call)}
              </div>
              {call.aiTranscript && (
                <Collapse
                  ghost
                  size="small"
                  items={[{ key: 'text', label: 'Расшифровка', children: <div className={styles.transcript}>{call.aiTranscript}</div> }]}
                />
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
};

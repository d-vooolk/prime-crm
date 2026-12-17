import React, { useState } from 'react';
import { Button, Empty, Input, Modal, Segmented, Spin, Tag } from 'antd';
import { CalendarOutlined, PhoneOutlined } from '@ant-design/icons';
import cn from 'classnames';
import dayjs from 'dayjs';
import { BookingProposal, bookingApi } from '@/api/booking.api';
import { recordsApi } from '@/api/records.api';
import { useBookingPendingCount, useBookingProposals, useInvalidateBooking } from '@/hooks/useBooking';
import { useNotify } from '@/hooks/useNotify';
import { LoadError } from '@/components/Shared/LoadError';
import { MessengerLinks } from '@/components/MessengerLinks';
import { RecordModal } from '@/components/RecordModal';
import { RecordDetailModal } from '@/components/RecordDetailModal';
import { RecordFormData } from '@/components/RecordModal/types';
import { Record as CrmRecord } from '@/types';
import { formatDateTime, formatPrice } from '@/utils/formatters';
import { telHref, toCrmPhone } from '@/pages/LeadsPage/leads.utils';
import { initialSide } from '@/utils/itemSide';
import { DayLoadStrip } from './DayLoadStrip';
import styles from './BookingPage.module.scss';

type Tab = 'pending' | 'handled';

const CHANNEL_LABELS: Record<string, string> = { instagram: 'Instagram' };

/** Окно записи сразу с данными предложения: машину администратор выбирает в справочнике сам */
function proposalFormData(p: BookingProposal): Partial<RecordFormData> {
  return {
    clientName: p.clientName,
    ...(p.phone && { clientPhone: toCrmPhone(p.phone) }),
    date: dayjs(p.scheduledAt).startOf('day').toISOString(),
    time: dayjs(p.scheduledAt).format('HH:mm'),
    // Цены — как согласовали с клиентом в переписке
    services: p.lines.map(s => ({
      serviceId: s.id,
      serviceName: s.name,
      categoryName: s.categoryName,
      price: s.price,
      quantity: s.quantity,
      estimatedTime: s.estimatedTime,
      hasEquipment: s.hasEquipment,
      isProduct: s.isProduct,
      ...(s.bySides && {
        bySides: true, defaultSide: s.defaultSide, standardPrice: s.standardPrice, ...initialSide(s.defaultSide, s.quantity),
      }),
    })),
    // Машина из справочника: если она уже есть у клиента, шаг 1 выберет её из его машин
    ...(p.carInfo && {
      carBrandId: p.carInfo.brandId,
      carBrand: p.carInfo.brand,
      carModelId: p.carInfo.modelId,
      carModel: p.carInfo.model,
      carGenerationId: p.carInfo.generationId ?? '',
      carGenerationName: p.carInfo.generationName ?? '',
      carYear: p.carInfo.year ?? '',
    }),
    ...(p.clientSourceId && { clientSourceId: p.clientSourceId }),
    clientNotes: [!p.carInfo && p.car && `Авто со слов клиента: ${p.car}`, p.summary].filter(Boolean).join('\n'),
  };
}

/**
 * «Согласование» (менеджер и выше): записи, которые ИИ-бот уже назначил клиенту в переписке.
 * «Записать» — окно новой записи с данными предложения; «Отклонить» — с клиентом
 * договаривается администратор. Сверху — загрузка дней и лимит, по которым решает бот
 */
export const BookingPage: React.FC = () => {
  const [tab, setTab] = useState<Tab>('pending');
  const notify = useNotify();
  const invalidate = useInvalidateBooking();
  const { data: proposals = [], isLoading, isError, error, refetch } = useBookingProposals(tab);
  const { data: pendingCount = 0 } = useBookingPendingCount();
  const [recording, setRecording] = useState<BookingProposal | null>(null);
  const [rejecting, setRejecting] = useState<BookingProposal | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectBusy, setRejectBusy] = useState(false);
  const [openedRecord, setOpenedRecord] = useState<CrmRecord | null>(null);

  const handleRecordCreated = async (proposal: BookingProposal, record: CrmRecord) => {
    try {
      await bookingApi.attachRecord(proposal.id, record.id);
    } catch (e) {
      notify.error(e, 'Запись создана, но предложение не отмечено');
    } finally {
      await invalidate();
    }
  };

  const confirmReject = async () => {
    if (!rejecting) return;
    setRejectBusy(true);
    try {
      await bookingApi.reject(rejecting.id, rejectReason.trim() || undefined);
      notify.toast.success('Предложение отклонено');
      setRejecting(null);
      setRejectReason('');
      await invalidate();
    } catch (e) {
      notify.error(e, 'Не удалось отклонить');
    } finally {
      setRejectBusy(false);
    }
  };

  const openRecord = async (recordId: string) => {
    try {
      setOpenedRecord(await recordsApi.getById(recordId));
    } catch (e) {
      notify.error(e, 'Не удалось открыть запись');
    }
  };

  const renderStatus = (p: BookingProposal) => {
    if (p.status === 'PENDING') return null;
    const who = [p.handledByName, p.handledAt && formatDateTime(p.handledAt)].filter(Boolean).join(', ');
    return (
      <div className={styles.handled}>
        {p.status === 'RECORDED' ? <Tag color="success">Записан</Tag> : <Tag color="error">Отклонено</Tag>}
        {who && <span className={styles.muted}>{who}</span>}
      </div>
    );
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>Согласование</h1>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pending', label: pendingCount > 0 ? `Ждут · ${pendingCount}` : 'Ждут' },
            { value: 'handled', label: 'Обработанные' },
          ]}
        />
      </div>

      <DayLoadStrip />

      {isError && <LoadError title="Не удалось загрузить записи на согласование" error={error} onRetry={() => refetch()} />}

      {isLoading ? (
        <div className={styles.loader}><Spin /></div>
      ) : proposals.length === 0 && !isError ? (
        <Empty
          className={styles.empty}
          description={tab === 'pending' ? 'Нет записей на согласование' : 'Обработанных пока нет'}
        />
      ) : (
        <div className={styles.list}>
          {proposals.map(p => (
            <article key={p.id} className={cn(styles.card, { [styles.cardNew]: p.status === 'PENDING' })}>
              <div className={styles.cardTop}>
                <span className={styles.name}>{p.clientName}</span>
                <Tag>{CHANNEL_LABELS[p.channel] ?? p.channel}</Tag>
              </div>

              <div className={styles.when}>{dayjs(p.scheduledAt).format('dd, D MMMM, HH:mm')}</div>

              {p.phone && (
                <div className={styles.phoneRow}>
                  <a className={styles.phone} href={telHref(p.phone)}>
                    <PhoneOutlined /> {p.phone}
                  </a>
                  <MessengerLinks phone={p.phone} />
                </div>
              )}

              {p.car && <div className={styles.meta}>Авто: {p.car}</div>}
              {p.summary && <p className={styles.message}>{p.summary}</p>}

              {p.services.length > 0 && (
                <ul className={styles.services}>
                  {p.services.map(s => <li key={s.id}>{s.name}</li>)}
                </ul>
              )}
              <div className={styles.amount}>Ориентировочно {formatPrice(p.amount)}</div>

              <div className={styles.meta}>Предложено {formatDateTime(p.createdAt)}</div>
              {p.rejectReason && <div className={styles.meta}>Причина: {p.rejectReason}</div>}
              {renderStatus(p)}

              <div className={styles.actions}>
                {p.status === 'PENDING' && (
                  <div className={styles.buttons}>
                    <Button danger onClick={() => setRejecting(p)}>Отклонить</Button>
                    <Button type="primary" icon={<CalendarOutlined />} onClick={() => setRecording(p)}>
                      Записать
                    </Button>
                  </div>
                )}
                {p.status === 'RECORDED' && p.recordId && (
                  <Button onClick={() => openRecord(p.recordId!)}>Открыть запись</Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <RecordModal
        open={!!recording}
        onClose={() => setRecording(null)}
        onSuccess={() => undefined}
        initialData={recording ? proposalFormData(recording) : undefined}
        onCreated={record => { if (recording) void handleRecordCreated(recording, record); }}
      />

      <Modal
        open={!!rejecting}
        title="Отклонить запись"
        okText="Отклонить"
        okButtonProps={{ danger: true, loading: rejectBusy }}
        cancelText="Отмена"
        onOk={confirmReject}
        onCancel={() => { setRejecting(null); setRejectReason(''); }}
      >
        <p>День освободится. Договоритесь с клиентом о другом времени в переписке.</p>
        <Input.TextArea
          value={rejectReason}
          onChange={e => setRejectReason(e.target.value)}
          placeholder="Причина (необязательно)"
          autoSize={{ minRows: 2, maxRows: 5 }}
          maxLength={1000}
        />
      </Modal>

      <RecordDetailModal
        record={openedRecord}
        open={!!openedRecord}
        onClose={() => setOpenedRecord(null)}
        onRefresh={() => { if (openedRecord) void openRecord(openedRecord.id); }}
      />
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Button, Drawer, Dropdown, Grid, Popconfirm, Space, Spin, Tooltip } from 'antd';
import {
  BellOutlined, DeleteOutlined, EyeInvisibleOutlined, FilterOutlined, InboxOutlined, PaperClipOutlined, RollbackOutlined, StopOutlined,
} from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { mailApi } from '@/api/mail.api';
import { mailKeys, useInvalidateMail, useMailMessage } from '@/hooks/useMail';
import { useNotify } from '@/hooks/useNotify';
import { formatDateTime } from '@/utils/formatters';
import { MailAttachment } from '@/types';
import { MailAttachmentViewer, LoadedAttachment } from '../MailAttachmentViewer';
import { MailDraft } from '../MailComposeModal';
import { MailRuleDraft } from '../MailRulesModal';
import { buildMailSrcDoc, buildReplyQuote, formatSize, replySubject, senderLabel } from '../mail.utils';
import styles from './MailMessageDrawer.module.scss';

interface Props {
  /** Открытое письмо; null — закрыто */
  id: string | null;
  onClose: () => void;
  /** «Ответить»: окно нового письма с адресом, темой и цитатой */
  onReply: (draft: MailDraft) => void;
  /** «Правило»: окно правил с отправителем или темой этого письма */
  onCreateRule: (draft: MailRuleDraft) => void;
}

/** Письмо целиком. На телефоне — на весь экран */
export const MailMessageDrawer: React.FC<Props> = ({ id, onClose, onReply, onCreateRule }) => {
  const isMobile = !Grid.useBreakpoint().md;
  const { data: msg, isLoading } = useMailMessage(id);
  const invalidate = useInvalidateMail();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [downloading, setDownloading] = useState<string | null>(null);

  // Сервер отметил письмо прочитанным — обновляем список и счётчики в меню
  useEffect(() => {
    if (msg) void invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msg?.id]);

  const [opened, setOpened] = useState<LoadedAttachment | null>(null);
  const openAttachment = async (att: MailAttachment) => {
    setDownloading(att.id);
    try {
      setOpened({ att, blob: await mailApi.getAttachment(att.id) });
    } catch (e) {
      notify.error(e, 'Не удалось открыть вложение');
    } finally {
      setDownloading(null);
    }
  };

  const reply = () => {
    if (!msg) return;
    // Текста нет — берём его из HTML (DOMParser скрипты не выполняет)
    const text = msg.text?.trim()
      || (msg.html ? new DOMParser().parseFromString(msg.html, 'text/html').body.textContent?.trim() ?? '' : '');
    onReply({
      account: msg.account,
      to: msg.replyTo ?? msg.fromAddress ?? '',
      subject: replySubject(msg.subject),
      text: buildReplyQuote(msg, text),
      replyToId: msg.id,
    });
  };

  // Открытие письма (GET) отмечает его прочитанным. Сначала закрываем окно и убираем письмо из кеша,
  // иначе обновление после отметки перезапросит открытое письмо и сервер снова сделает его прочитанным
  const markUnread = async () => {
    if (!msg) return;
    onClose();
    queryClient.removeQueries({ queryKey: mailKeys.message(msg.id) });
    try {
      await mailApi.setRead(msg.id, false);
      await invalidate();
    } catch (e) {
      notify.error(e, 'Не удалось отметить письмо');
    }
  };

  // Письма больше нет: закрываем окно и убираем письмо из кеша. Одного закрытия мало — оно
  // применится только со следующей отрисовкой, и обновление успевало перезапросить письмо: «Письмо не найдено»
  const closeRemoved = () => {
    onClose();
    if (id) queryClient.removeQueries({ queryKey: mailKeys.message(id) });
    void invalidate();
  };

  // Письмо уходит из текущей вкладки — окно закрывается, как при удалении
  const toggleNotification = async () => {
    if (!msg) return;
    try {
      await mailApi.setNotification(msg.id, !msg.isNotification);
      notify.toast.success(msg.isNotification ? 'Письмо во «Входящих»' : 'Письмо в «Уведомлениях»');
      closeRemoved();
    } catch (e) {
      notify.error(e, 'Не удалось перенести письмо');
    }
  };

  const createRule = (by: 'from' | 'subject') => {
    if (!msg) return;
    onCreateRule(by === 'from'
      ? { fromContains: msg.fromAddress ?? msg.fromName ?? '', action: 'NOTIFICATIONS', account: msg.account }
      : { subjectContains: msg.subject ?? '', action: 'NOTIFICATIONS', account: msg.account });
  };

  const [movingToSpam, setMovingToSpam] = useState(false);
  const toSpam = async () => {
    if (!msg) return;
    setMovingToSpam(true);
    try {
      await mailApi.moveToSpam(msg.id);
      notify.toast.success('Письмо перенесено в спам');
      closeRemoved();
    } catch (e) {
      notify.error(e, 'Не удалось перенести в спам');
    } finally {
      setMovingToSpam(false);
    }
  };

  const remove = async () => {
    if (!msg) return;
    try {
      await mailApi.deleteMessage(msg.id);
      closeRemoved();
    } catch (e) {
      notify.error(e, 'Не удалось удалить письмо');
    }
  };

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      width={isMobile ? '100%' : 760}
      title={msg?.subject || (isLoading ? '' : '(без темы)')}
      destroyOnHidden
      classNames={{ body: styles.body }}
      extra={msg && (
        <Space size="small">
          {(msg.replyTo || msg.fromAddress) && (
            <Tooltip title={msg.replyTo ? `Ответить на ${msg.replyTo}` : 'Ответить'}>
              <Button type="primary" icon={<RollbackOutlined />} onClick={reply}>{!isMobile && 'Ответить'}</Button>
            </Tooltip>
          )}
          <Tooltip title="Отметить непрочитанным">
            <Button icon={<EyeInvisibleOutlined />} onClick={markUnread} />
          </Tooltip>
          <Tooltip title={msg.isNotification ? 'Вернуть во «Входящие»' : 'Перенести в «Уведомления»'}>
            <Button icon={msg.isNotification ? <InboxOutlined /> : <BellOutlined />} onClick={toggleNotification} />
          </Tooltip>
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                { key: 'from', label: 'Правило для этого отправителя' },
                { key: 'subject', label: 'Правило для этой темы', disabled: !msg.subject },
              ],
              onClick: ({ key }) => createRule(key as 'from' | 'subject'),
            }}
          >
            <Tooltip title="Правило для входящих">
              <Button icon={<FilterOutlined />} />
            </Tooltip>
          </Dropdown>
          <Popconfirm
            title="Перенести в спам?"
            description="Письмо уйдёт в папку «Спам» в почтовом ящике и пропадёт из CRM"
            okText="В спам"
            onConfirm={toSpam}
          >
            <Tooltip title="В спам">
              <Button icon={<StopOutlined />} loading={movingToSpam}>{!isMobile && 'В спам'}</Button>
            </Tooltip>
          </Popconfirm>
          <Popconfirm title="Удалить письмо из CRM?" description="В почтовом ящике оно останется" onConfirm={remove}>
            <Button danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )}
    >
      {isLoading || !msg ? (
        <div className={styles.loading}><Spin /></div>
      ) : (
        <>
          <div className={styles.meta}>
            <div className={styles.from}>
              {senderLabel(msg)}
              {msg.fromName && msg.fromAddress && (
                <a href={`mailto:${msg.fromAddress}`} className={styles.address}>&lt;{msg.fromAddress}&gt;</a>
              )}
            </div>
            <div className={styles.secondary}>Тема: {msg.subject || '(без темы)'}</div>
            {msg.to && <div className={styles.secondary}>Кому: {msg.to}</div>}
            <div className={styles.secondary}>{formatDateTime(msg.date)}</div>
          </div>

          {msg.attachments.length > 0 && (
            <div className={styles.attachments}>
              {msg.attachments.map(att => (
                <Button
                  key={att.id}
                  size="small"
                  icon={<PaperClipOutlined />}
                  loading={downloading === att.id}
                  onClick={() => openAttachment(att)}
                  className={styles.attachment}
                >
                  <span className={styles.attachmentName}>{att.originalName}</span>
                  <span className={styles.secondary}>{formatSize(att.size)}</span>
                </Button>
              ))}
            </div>
          )}

          {msg.html ? (
            // Без allow-scripts и allow-same-origin: письмо не выполнит код и не достанет до CRM
            <iframe
              title="Письмо"
              className={styles.frame}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              srcDoc={buildMailSrcDoc(msg.html)}
            />
          ) : (
            <pre className={styles.text}>{msg.text || 'Письмо без текста'}</pre>
          )}
        </>
      )}
      <MailAttachmentViewer file={opened} onClose={() => setOpened(null)} />
    </Drawer>
  );
};

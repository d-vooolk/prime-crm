import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Avatar, Badge, Button, Empty, Image, Input, Spin } from 'antd';
import { ArrowLeftOutlined, InstagramOutlined, SendOutlined, UserOutlined } from '@ant-design/icons';
import cn from 'classnames';
import { useQueryClient } from '@tanstack/react-query';
import { IG_MESSAGE_MAX, IgAttachment, IgDialog, IgDialogDetail, IgMessage, instagramApi } from '@/api/instagram.api';
import { instagramKeys, useInstagramDialog, useInstagramDialogs } from '@/hooks/useInstagram';
import { useNotify } from '@/hooks/useNotify';
import { LoadError } from '@/components/Shared/LoadError';
import { formatTime } from '@/utils/formatters';
import { dialogPreview, dialogTime, dialogTitle, lastIncomingId, windowNotice, withDayDividers } from './direct.utils';
import styles from './DirectPage.module.scss';

/** На телефоне Enter — перенос строки (отправка кнопкой), на компьютере Enter отправляет */
const coarsePointer = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

/**
 * «Директ» — переписка с клиентами в Instagram (менеджер и выше). Сообщения приходят вебхуком,
 * ответ уходит от имени аккаунта сервиса. Слева диалоги, справа переписка; на телефоне — по очереди
 */
export const DirectPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const selected = searchParams.get('u');
  const { data: dialogs = [], isLoading, isError, error, refetch } = useInstagramDialogs();

  const open = (igUserId: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (igUserId) next.set('u', igUserId);
    else next.delete('u');
    setSearchParams(next, { replace: !!selected && !!igUserId });
  };

  return (
    <div className={cn(styles.page, selected && styles.chatOpen)}>
      <aside className={styles.list}>
        <h1 className={styles.title}><InstagramOutlined /> Директ</h1>
        {isError && <LoadError title="Не удалось загрузить диалоги" error={error} onRetry={() => refetch()} />}
        {isLoading ? (
          <div className={styles.loader}><Spin /></div>
        ) : !dialogs.length && !isError ? (
          <Empty className={styles.empty} description="Сообщений в Instagram пока нет" />
        ) : (
          dialogs.map(d => (
            <DialogItem key={d.igUserId} dialog={d} active={d.igUserId === selected} onClick={() => open(d.igUserId)} />
          ))
        )}
      </aside>
      <section className={styles.chat}>
        {selected
          ? <Chat key={selected} igUserId={selected} onBack={() => open(null)} />
          : <div className={styles.placeholder}>Выберите диалог слева</div>}
      </section>
    </div>
  );
};

const ContactAvatar: React.FC<{ src: string | null; size: number }> = ({ src, size }) => (
  <Avatar size={size} src={src || undefined} icon={<UserOutlined />} className={styles.avatar} />
);

const DialogItem: React.FC<{ dialog: IgDialog; active: boolean; onClick: () => void }> = ({ dialog, active, onClick }) => (
  <button type="button" className={cn(styles.dialog, active && styles.dialogActive)} onClick={onClick}>
    <ContactAvatar src={dialog.profilePic} size={44} />
    <span className={styles.dialogBody}>
      <span className={styles.dialogTop}>
        <span className={cn(styles.dialogName, dialog.unread > 0 && styles.unread)}>{dialogTitle(dialog)}</span>
        <span className={styles.dialogTime}>{dialogTime(dialog.lastAt)}</span>
      </span>
      <span className={styles.dialogTop}>
        <span className={cn(styles.dialogPreview, dialog.unread > 0 && styles.unread)}>{dialogPreview(dialog)}</span>
        {dialog.unread > 0 && <Badge count={dialog.unread} size="small" />}
      </span>
    </span>
  </button>
);

const Chat: React.FC<{ igUserId: string; onBack: () => void }> = ({ igUserId, onBack }) => {
  const notify = useNotify();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useInstagramDialog(igUserId);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const markedRef = useRef<string | null>(null);

  const messages = data?.messages;
  const rows = useMemo(() => withDayDividers(messages ?? []), [messages]);
  const lastId = messages?.[messages.length - 1]?.id;

  // Новое сообщение — прокрутка вниз
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  // Открытый диалог прочитан: отмечаем при каждом новом сообщении клиента
  const incomingId = messages ? lastIncomingId(messages) : null;
  useEffect(() => {
    if (!incomingId || markedRef.current === incomingId) return;
    markedRef.current = incomingId;
    instagramApi.markRead(igUserId)
      .then(() => qc.invalidateQueries({ queryKey: instagramKeys.dialogs }))
      .then(() => qc.invalidateQueries({ queryKey: instagramKeys.unreadCount }))
      .catch(() => { markedRef.current = null; });
  }, [incomingId, igUserId, qc]);

  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    try {
      const message = await instagramApi.send(igUserId, value);
      setText('');
      qc.setQueryData<IgDialogDetail>(instagramKeys.dialog(igUserId), prev => (
        prev && !prev.messages.some(m => m.id === message.id)
          ? { ...prev, messages: [...prev.messages, message] }
          : prev
      ));
      qc.invalidateQueries({ queryKey: instagramKeys.all });
    } catch (e) {
      notify.error(e, 'Сообщение не отправлено');
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !coarsePointer()) {
      e.preventDefault();
      send();
    }
  };

  const notice = data ? windowNotice(data.window, data.lastIncomingAt) : null;
  const disabled = !data || data.window === 'closed' || !data.canSend;

  return (
    <div className={styles.chatInner}>
      <header className={styles.chatHeader}>
        <Button type="text" icon={<ArrowLeftOutlined />} className={styles.back} onClick={onBack} aria-label="К диалогам" />
        {data && (
          <>
            <ContactAvatar src={data.profilePic} size={36} />
            <div className={styles.chatTitle}>
              <div className={styles.dialogName}>{dialogTitle(data)}</div>
              {data.username && (
                <a
                  className={styles.profileLink}
                  href={`https://instagram.com/${encodeURIComponent(data.username)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  @{data.username}
                </a>
              )}
            </div>
          </>
        )}
      </header>

      <div className={styles.messages} ref={scrollRef}>
        {isError && <LoadError title="Не удалось загрузить диалог" error={error} onRetry={() => refetch()} />}
        {isLoading && <div className={styles.loader}><Spin /></div>}
        {rows.map(row => (row.kind === 'day'
          ? <div key={row.key} className={styles.day}>{row.label}</div>
          : <Bubble key={row.key} message={row.message} />))}
      </div>

      <footer className={styles.composer}>
        {data && !data.canSend && <div className={styles.notice}>Отправка не настроена на сервере</div>}
        {notice && <div className={cn(styles.notice, data?.window === 'closed' && styles.noticeClosed)}>{notice}</div>}
        <div className={styles.composerRow}>
          <Input.TextArea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={onKeyDown}
            autoSize={{ minRows: 1, maxRows: 6 }}
            maxLength={IG_MESSAGE_MAX}
            placeholder="Сообщение"
            disabled={disabled}
            className={styles.input}
          />
          <Button
            type="primary"
            icon={<SendOutlined />}
            loading={sending}
            disabled={disabled || !text.trim()}
            onClick={send}
            aria-label="Отправить"
          />
        </div>
      </footer>
    </div>
  );
};

const Bubble: React.FC<{ message: IgMessage }> = ({ message }) => (
  <div className={cn(styles.bubbleRow, message.fromUs && styles.bubbleRowOurs)}>
    <div className={cn(styles.bubble, message.fromUs && styles.bubbleOurs)}>
      {message.attachments?.map((a, i) => <Attachment key={i} attachment={a} />)}
      {message.text && <div className={styles.text}>{message.text}</div>}
      <div className={styles.meta}>
        {message.sentByName && <span>{message.sentByName} · </span>}
        {formatTime(message.sentAt)}
      </div>
    </div>
  </div>
);

const ATTACHMENT_LABELS: Record<string, string> = {
  video: 'Видео',
  audio: 'Голосовое',
  file: 'Файл',
  share: 'Публикация',
  story_mention: 'Упоминание в истории',
  reel: 'Reels',
  ig_reel: 'Reels',
};

/** Вложение по временной ссылке Meta: картинка — превью, остальное — ссылкой */
const Attachment: React.FC<{ attachment: IgAttachment }> = ({ attachment }) => {
  if (!attachment.url) return <div className={styles.attachment}>{ATTACHMENT_LABELS[attachment.type] ?? 'Вложение'}</div>;
  if (attachment.type === 'image') return <Image src={attachment.url} width={200} className={styles.image} />;
  if (attachment.type === 'audio') return <audio controls src={attachment.url} className={styles.audio} />;
  return (
    <a className={styles.attachment} href={attachment.url} target="_blank" rel="noreferrer">
      {ATTACHMENT_LABELS[attachment.type] ?? 'Вложение'}
    </a>
  );
};

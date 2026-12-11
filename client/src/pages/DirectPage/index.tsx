import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Avatar, Badge, Button, Empty, Image, Input, Modal, Spin, Switch, Tooltip } from 'antd';
import {
  ArrowLeftOutlined, BulbOutlined, ExclamationCircleOutlined, InstagramOutlined, LoadingOutlined, PlayCircleFilled, SendOutlined,
  UserOutlined,
} from '@ant-design/icons';
import cn from 'classnames';
import { useQueryClient } from '@tanstack/react-query';
import {
  IG_MESSAGE_MAX, IgAttachment, IgDialog, IgDialogDetail, IgDraftPart, IgMessage, instagramApi,
} from '@/api/instagram.api';
import { instagramKeys, useAiReplySettings, useInstagramDialog, useInstagramDialogs } from '@/hooks/useInstagram';
import { useNotify } from '@/hooks/useNotify';
import { LoadError } from '@/components/Shared/LoadError';
import { formatTime } from '@/utils/formatters';
import {
  dialogPreview, dialogTime, dialogTitle, lastIncomingId, seenMessageId, windowNotice, withDayDividers,
} from './direct.utils';
import { AiDraftPanel } from './AiDraftPanel';
import { ToReviewButton } from './ToReviewButton';
import { QuickReplies } from './QuickReplies';
import styles from './DirectPage.module.scss';

/** Наше сообщение, которое ещё уходит (или не ушло) — показывается в переписке сразу */
interface PendingMessage {
  localId: number;
  text: string;
  failed: boolean;
  /** Ждёт паузу черновика («Вас записать?» после цены) — уйдёт в это время, если клиент не ответит */
  sendAt?: number;
}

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
  const [pending, setPending] = useState<PendingMessage[]>([]);
  // Отправка по очереди: сообщения (и части черновика) уходят клиенту в том порядке, в каком их отправили
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const nextIdRef = useRef(0);
  // Части черновика, которые ждут паузу: таймеры, чтобы отменить или отправить сразу
  const scheduledRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  // Черновик, на который уже ответили: сервер очистит его после отправки, а до тех пор обновление диалога
  // вернуло бы его обратно — и его можно было бы отправить второй раз
  const [answeredDraftAt, setAnsweredDraftAt] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const { data: aiSettings } = useAiReplySettings();
  const scrollRef = useRef<HTMLDivElement>(null);
  const markedRef = useRef<string | null>(null);

  const messages = data?.messages;
  const rows = useMemo(() => withDayDividers(messages ?? []), [messages]);
  const lastId = messages?.[messages.length - 1]?.id;

  // Новое сообщение (в т.ч. только что отправленное) — прокрутка вниз
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId, pending.length]);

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

  /** Одно сообщение из очереди: ушло — встаёт в переписку настоящим, нет — остаётся с «Повторить» */
  const deliver = async (localId: number, value: string) => {
    try {
      const message = await instagramApi.send(igUserId, value);
      qc.setQueryData<IgDialogDetail>(instagramKeys.dialog(igUserId), prev => (
        prev && !prev.messages.some(m => m.id === message.id)
          ? { ...prev, messages: [...prev.messages, message] }
          : prev
      ));
      setPending(list => list.filter(p => p.localId !== localId));
      qc.invalidateQueries({ queryKey: instagramKeys.all });
    } catch (e) {
      setPending(list => list.map(p => (p.localId === localId ? { ...p, failed: true } : p)));
      notify.error(e, 'Сообщение не отправлено');
    }
  };

  const enqueue = (localId: number, value: string) => {
    queueRef.current = queueRef.current.then(() => deliver(localId, value));
  };

  /** Сообщение сразу появляется в переписке с крутилкой, отправка — в фоне */
  const sendText = (value: string) => {
    const localId = ++nextIdRef.current;
    setPending(list => [...list, { localId, text: value, failed: false }]);
    if (data?.ai.draftAt) setAnsweredDraftAt(data.ai.draftAt);
    enqueue(localId, value);
  };

  /** Часть черновика после паузы: в переписке сразу с отсчётом, уходит в очередь по таймеру */
  const schedule = (value: string, delayMs: number) => {
    const localId = ++nextIdRef.current;
    setPending(list => [...list, { localId, text: value, failed: false, sendAt: Date.now() + delayMs }]);
    scheduledRef.current.set(localId, setTimeout(() => sendScheduledNow(localId, value), delayMs));
  };

  const sendScheduledNow = (localId: number, value: string) => {
    clearTimeout(scheduledRef.current.get(localId));
    if (!scheduledRef.current.delete(localId)) return;
    setPending(list => list.map(p => (p.localId === localId ? { ...p, sendAt: undefined } : p)));
    enqueue(localId, value);
  };

  const cancelScheduled = (localId: number) => {
    clearTimeout(scheduledRef.current.get(localId));
    scheduledRef.current.delete(localId);
    setPending(list => list.filter(p => p.localId !== localId));
  };

  // Клиент написал, пока ждала часть черновика, — она могла устареть: не отправляем
  const scheduledIncomingRef = useRef(incomingId);
  useEffect(() => {
    if (incomingId === scheduledIncomingRef.current) return;
    scheduledIncomingRef.current = incomingId;
    if (!scheduledRef.current.size) return;
    const ids = [...scheduledRef.current.keys()];
    ids.forEach(cancelScheduled);
    notify.toast.info('Клиент ответил — отложенное сообщение не отправлено');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- только при новом сообщении клиента
  }, [incomingId]);

  // Ушли из диалога — отложенное не отправляется
  useEffect(() => {
    const timers = scheduledRef.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  const retry = (localId: number) => {
    const item = pending.find(p => p.localId === localId);
    if (!item) return;
    setPending(list => list.map(p => (p.localId === localId ? { ...p, failed: false } : p)));
    enqueue(localId, item.text);
  };

  const discard = (localId: number) => setPending(list => list.filter(p => p.localId !== localId));

  /** Черновик нейросети: части — отдельными сообщениями, по порядку; с паузы и дальше — по таймеру */
  const sendParts = async (parts: IgDraftPart[]) => {
    let delay = 0;
    for (const part of parts) {
      delay += part.delayMs;
      if (delay) schedule(part.text, delay);
      else sendText(part.text);
    }
  };

  /** Быстрый ответ — в конец поля, с новой строки, если там уже что-то написано */
  const insertQuickReply = (value: string) => {
    setText(prev => {
      const base = prev.trimEnd();
      return (base ? `${base}\n${value}` : value).slice(0, IG_MESSAGE_MAX);
    });
  };

  const send = () => {
    const value = text.trim();
    if (!value) return;
    sendText(value);
    setText('');
  };

  const refreshDialog = () => qc.invalidateQueries({ queryKey: instagramKeys.dialog(igUserId) });

  const suggest = async () => {
    setSuggesting(true);
    try {
      const result = await instagramApi.aiSuggest(igUserId);
      if (result.outcome === 'error') notify.toast.error('Нейросеть не ответила, попробуйте ещё раз');
      else if (result.outcome === 'stale') notify.toast.info('Пока нейросеть думала, пришло новое сообщение');
      await refreshDialog();
    } catch (e) {
      notify.error(e, 'Нейросеть не ответила');
    } finally {
      setSuggesting(false);
    }
  };

  const togglePaused = async (on: boolean) => {
    try {
      await instagramApi.aiPaused(igUserId, !on);
      await refreshDialog();
    } catch (e) {
      notify.error(e, 'Не удалось переключить нейросеть');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !coarsePointer()) {
      e.preventDefault();
      send();
    }
  };

  const notice = data ? windowNotice(data.window, data.lastIncomingAt) : null;
  const seenId = useMemo(() => seenMessageId(messages ?? [], data?.clientSeenAt ?? null), [messages, data?.clientSeenAt]);
  const ai = data && data.ai.draftAt && data.ai.draftAt === answeredDraftAt
    ? { ...data.ai, draftParts: [], draftNote: null, draftBooking: null }
    : data?.ai;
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
            <div className={styles.headerActions}>
              {aiSettings?.mode === 'AUTO' && (
                <Tooltip title={data.ai.paused ? `Нейросеть молчит в этом диалоге: ${data.ai.pauseReason ?? ''}` : 'Нейросеть отвечает в этом диалоге'}>
                  <span className={styles.aiSwitch}>
                    <Switch size="small" checked={!data.ai.paused} onChange={togglePaused} />
                    <span className={styles.aiSwitchLabel}>Автоответ</span>
                  </span>
                </Tooltip>
              )}
              {aiSettings?.configured && (
                <Tooltip title="Предложить ответ — черновик от нейросети">
                  <Button icon={<BulbOutlined />} loading={suggesting} onClick={suggest} aria-label="Предложить ответ" />
                </Tooltip>
              )}
              <ToReviewButton igUserId={igUserId} />
            </div>
          </>
        )}
      </header>

      <div className={styles.messages} ref={scrollRef}>
        {isError && <LoadError title="Не удалось загрузить диалог" error={error} onRetry={() => refetch()} />}
        {isLoading && <div className={styles.loader}><Spin /></div>}
        {rows.map(row => (row.kind === 'day'
          ? <div key={row.key} className={styles.day}>{row.label}</div>
          : <Bubble key={row.key} message={row.message} seen={row.message.id === seenId} />))}
        {pending.map(p => (
          <PendingBubble
            key={p.localId}
            message={p}
            onRetry={() => retry(p.localId)}
            onDiscard={() => discard(p.localId)}
            onSendNow={() => sendScheduledNow(p.localId, p.text)}
            onCancel={() => cancelScheduled(p.localId)}
          />
        ))}
      </div>

      <footer className={styles.composer}>
        {data && !data.canSend && <div className={styles.notice}>Отправка не настроена на сервере</div>}
        {notice && <div className={cn(styles.notice, data?.window === 'closed' && styles.noticeClosed)}>{notice}</div>}
        {ai && (
          <AiDraftPanel
            igUserId={igUserId}
            ai={ai}
            sendDisabled={disabled}
            onInsert={setText}
            onSend={sendParts}
            onChanged={refreshDialog}
          />
        )}
        <div className={styles.composerRow}>
          <div className={styles.inputWrap}>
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
            <span className={styles.inputAction}>
              <QuickReplies disabled={disabled} onInsert={insertQuickReply} />
            </span>
          </div>
          <Button
            type="primary"
            icon={<SendOutlined />}
            disabled={disabled || !text.trim()}
            onClick={send}
            aria-label="Отправить"
          />
        </div>
      </footer>
    </div>
  );
};

/** seen — клиент прочитал (под последним нашим сообщением, как в Instagram) */
const Bubble: React.FC<{ message: IgMessage; seen?: boolean }> = ({ message, seen }) => (
  <>
  <div className={cn(styles.bubbleRow, message.fromUs && styles.bubbleRowOurs)}>
    <div className={cn(styles.bubble, message.fromUs && styles.bubbleOurs)}>
      {message.attachments?.map((a, i) => <Attachment key={i} attachment={a} />)}
      {message.text && <div className={styles.text}>{message.text}</div>}
      <div className={styles.meta}>
        {message.sentByName && <span>{message.sentByName} · </span>}
        {message.byAi && !message.sentByName && <span>Нейросеть · </span>}
        {formatTime(message.sentAt)}
      </div>
    </div>
  </div>
  {seen && <div className={styles.seen}>Просмотрено</div>}
  </>
);

interface PendingBubbleProps {
  message: PendingMessage;
  onRetry: () => void;
  onDiscard: () => void;
  onSendNow: () => void;
  onCancel: () => void;
}

/** Секунды до отправки отложенной части — тикают раз в секунду */
function useSecondsLeft(sendAt: number | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!sendAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sendAt]);
  return sendAt ? Math.max(0, Math.ceil((sendAt - now) / 1000)) : 0;
}

/**
 * Наше сообщение до ответа сервера: крутилка вместо времени; не ушло — «Повторить» или убрать;
 * отложенная часть черновика — отсчёт, «Сейчас» и «Отменить»
 */
const PendingBubble: React.FC<PendingBubbleProps> = ({ message, onRetry, onDiscard, onSendNow, onCancel }) => {
  const secondsLeft = useSecondsLeft(message.sendAt);
  return (
  <div className={cn(styles.bubbleRow, styles.bubbleRowOurs)}>
    <div className={cn(styles.bubble, styles.bubbleOurs, styles.bubblePending, message.failed && styles.bubbleFailed)}>
      <div className={styles.text}>{message.text}</div>
      <div className={styles.meta}>
        {message.sendAt ? (
          <span className={styles.failedMeta}>
            Через {secondsLeft} с ·{' '}
            <button type="button" className={styles.metaAction} onClick={onSendNow}>Сейчас</button>
            {' · '}
            <button type="button" className={styles.metaAction} onClick={onCancel}>Отменить</button>
          </span>
        ) : message.failed ? (
          <span className={styles.failedMeta}>
            <ExclamationCircleOutlined /> Не отправлено ·{' '}
            <button type="button" className={styles.metaAction} onClick={onRetry}>Повторить</button>
            {' · '}
            <button type="button" className={styles.metaAction} onClick={onDiscard}>Убрать</button>
          </span>
        ) : (
          <LoadingOutlined aria-label="Отправляется" />
        )}
      </div>
    </div>
  </div>
  );
};

/** Видео клиента: кадр с кнопкой воспроизведения, по нажатию — плеер в окне поверх диалога */
const VideoAttachment: React.FC<{ url: string }> = ({ url }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={styles.video} onClick={() => setOpen(true)} aria-label="Открыть видео">
        {/* #t=0.1 — Safari показывает первый кадр вместо чёрного прямоугольника */}
        <video src={`${url}#t=0.1`} preload="metadata" muted playsInline className={styles.videoPreview} />
        <PlayCircleFilled className={styles.videoPlay} />
      </button>
      <Modal
        open={open}
        onCancel={() => setOpen(false)}
        footer={null}
        centered
        destroyOnHidden
        width="min(900px, 95vw)"
        className={styles.videoModal}
      >
        <video src={url} controls autoPlay playsInline className={styles.videoPlayer} />
      </Modal>
    </>
  );
};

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
  if (attachment.type === 'video') return <VideoAttachment url={attachment.url} />;
  return (
    <a className={styles.attachment} href={attachment.url} target="_blank" rel="noreferrer">
      {ATTACHMENT_LABELS[attachment.type] ?? 'Вложение'}
    </a>
  );
};

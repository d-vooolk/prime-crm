import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert, Button, Input, Upload, Popconfirm, Progress, Empty, Divider,
} from 'antd';
import { EditOutlined, UploadOutlined, DeleteOutlined, ThunderboltOutlined, UndoOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import cn from 'classnames';
import dayjs from 'dayjs';
import { wikiApi } from '@/api/wiki.api';
import { WikiEntry, WikiKey, WikiMedia } from '@/types';
import { useNotify } from '@/hooks/useNotify';
import { useAuthStore } from '@/store/authStore';
import { WikiPhotoGallery, GalleryPhoto } from './WikiPhotoGallery';
import { WikiProducts } from './WikiProducts';
import { clearDraft, draftKey, readDraft, writeDraft } from './wikiDraft';
import styles from './WikiPage.module.scss';

interface Props {
  carKey: WikiKey;
  /** Раздел карточки; null — «Общее» */
  sectionId: string | null;
  entry: WikiEntry | null;
  setEntry: React.Dispatch<React.SetStateAction<WikiEntry | null>>;
  placeholder: string;
  /** Карточка изменилась — родитель обновляет список заполненных */
  onChanged: () => void;
}

// Тот же предел, что на сервере (server/src/routes/wiki.routes.ts) и в nginx
const MAX_FILE_SIZE_MB = 300;
const MEDIA_EXT = /\.(jpe?g|png|gif|webp|bmp|heic|heif|mp4|mov|m4v|webm|avi|mkv|3gp)$/i;

/** Проверяем до отправки, чтобы не гонять по сети файл, который сервер всё равно отклонит. */
function validateFile(file: File): string | null {
  const isMedia = file.type.startsWith('image/') || file.type.startsWith('video/') || MEDIA_EXT.test(file.name);
  if (!isMedia) return 'можно загружать только фото и видео';
  if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) return `файл больше ${MAX_FILE_SIZE_MB} МБ`;
  return null;
}

interface UploadState {
  uid: string;
  name: string;
  percent: number;
}

export const wikiKeyString = (k: WikiKey) => `${k.markId}/${k.modelId}/${k.generationId}`;

/** Текст раздела карточки */
export function sectionContent(entry: WikiEntry | null, sectionId: string | null) {
  if (!entry) return '';
  return sectionId ? entry.sections.find(s => s.sectionId === sectionId)?.content ?? '' : entry.content;
}

/** Файлы раздела карточки */
export function sectionMedia(entry: WikiEntry | null, sectionId: string | null) {
  return entry?.media.filter(m => (m.sectionId ?? null) === sectionId) ?? [];
}

/**
 * Новый список медиа, но уже показанные файлы остаются теми же объектами —
 * плитки галереи (memo) не перерисовываются и не перезагружают картинки.
 */
function mergeMedia(prev: WikiEntry | null, next: WikiEntry | null): WikiEntry | null {
  if (!prev || !next || prev.id !== next.id) return next;
  const byId = new Map(prev.media.map(m => [m.id, m]));
  return {
    ...next,
    media: next.media.map(m => {
      const old = byId.get(m.id);
      return old && old.thumbUrl === m.thumbUrl && old.mediumUrl === m.mediumUrl ? old : m;
    }),
  };
}

/** Раздел карточки вики: текст и фото/видео. «Общее» и разделы по видам работ устроены одинаково. */
export const WikiSectionPanel: React.FC<Props> = ({
  carKey, sectionId, entry, setEntry, placeholder, onChanged,
}) => {
  const notify = useNotify();
  const queryClient = useQueryClient();
  const content = sectionContent(entry, sectionId);
  const userId = useAuthStore(s => s.user?.id ?? '');
  const storageKey = draftKey(userId, wikiKeyString(carKey), sectionId);
  // Несохранённый текст с прошлого раза (панель монтируется уже с загруженной карточкой)
  const [restored, setRestored] = useState(() => readDraft(localStorage, storageKey, content));
  // Пустой раздел сразу открываем на заполнение
  const [editing, setEditing] = useState(!content || !!restored);
  const [draft, setDraftState] = useState(restored?.text ?? content);
  // Текст, с которого начали править: сервер по нему видит, что раздел тем временем изменил кто-то ещё
  const [base, setBase] = useState(restored?.base ?? content);
  // Раздел изменили, пока мы писали, — новая версия, чтобы сверить
  const [conflict, setConflict] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [polishing, setPolishing] = useState(false);
  // Текст до правки нейросетью — чтобы вернуть, если результат не понравился
  const [beforePolish, setBeforePolish] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadState[]>([]);

  // Загрузки идут пачкой и параллельно: считаем активные, чтобы в конце пачки один раз
  // сверить карточку с сервером и один раз обновить список у родителя
  const activeUploads = useRef(0);
  const batchChanged = useRef(false);
  const entryRef = useRef(entry);
  entryRef.current = entry;
  // Пользователь мог переключить автомобиль, пока файлы грузились, — ответы старой карточки игнорируем
  const currentKey = useRef(wikiKeyString(carKey));
  currentKey.current = wikiKeyString(carKey);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const setDraft = (text: string) => {
    setDraftState(text);
    writeDraft(localStorage, storageKey, text, base);
  };

  /** Поле снова равно разделу, черновика на устройстве нет */
  const resetDraft = (text: string) => {
    setDraftState(text);
    setBase(text);
    setConflict(null);
    setRestored(null);
    clearDraft(localStorage, storageKey);
  };

  const startEdit = () => {
    resetDraft(content);
    setBeforePolish(null);
    setEditing(true);
  };

  const cancelEdit = () => {
    resetDraft(content);
    setBeforePolish(null);
    setEditing(!content);
  };

  /** Ошибки и пунктуацию правит нейросеть; результат только подставляется в поле — сохраняет человек */
  const polish = async () => {
    const source = draft;
    setPolishing(true);
    try {
      const polished = await wikiApi.polishText(source);
      if (polished.trim() === source.trim()) {
        notify.success('Ошибок не найдено');
        return;
      }
      setBeforePolish(source);
      setDraft(polished);
      notify.success('Текст поправлен — проверьте и сохраните');
    } catch (e) {
      notify.error(e, 'Не удалось поправить текст');
    } finally {
      setPolishing(false);
    }
  };

  const undoPolish = () => {
    if (beforePolish === null) return;
    setDraft(beforePolish);
    setBeforePolish(null);
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await wikiApi.saveContent(carKey, sectionId, draft, base);
      resetDraft(sectionContent(saved, sectionId));
      setEntry(prev => mergeMedia(prev, saved));
      setEditing(!sectionContent(saved, sectionId));
      setBeforePolish(null);
      notify.success('Сохранено');
      onChanged();
      // Описанный раздел уходит из «упущенной прибыли»
      void queryClient.invalidateQueries({ queryKey: ['missed-wiki'] });
    } catch (e) {
      notify.error(e, 'Текст не сохранён');
      await checkConflict();
    } finally {
      setSaving(false);
    }
  };

  /**
   * Не сохранилось: если раздел изменил кто-то другой, показываем его версию рядом со своим текстом.
   * Следующее «Сохранить» — уже осознанно поверх неё, поэтому исходным становится новая версия
   */
  const checkConflict = async () => {
    const key = carKey;
    const fresh = await wikiApi.getEntry(key).catch(() => null);
    if (!fresh || currentKey.current !== wikiKeyString(key)) return;
    const current = sectionContent(fresh, sectionId);
    if (current === base) return;
    setEntry(prev => mergeMedia(prev, fresh));
    setConflict(current);
    setBase(current);
    writeDraft(localStorage, storageKey, draft, current);
  };

  const reloadEntry = async (key: WikiKey) => {
    const fresh = await wikiApi.getEntry(key);
    if (currentKey.current === wikiKeyString(key)) setEntry(prev => mergeMedia(prev, fresh));
  };

  const finishUpload = (key: WikiKey) => {
    activeUploads.current -= 1;
    if (activeUploads.current > 0 || !batchChanged.current) return;
    batchChanged.current = false;
    // Сверка в конце пачки: подтягивает всё, что не удалось дописать локально
    reloadEntry(key).catch(() => {
      // Намеренно молча: файлы уже загружены и показаны, сверка лишь уточняет список
    });
    onChangedRef.current();
    void queryClient.invalidateQueries({ queryKey: ['missed-wiki'] });
  };

  const upload = async (file: File, uid: string) => {
    const problem = validateFile(file);
    if (problem) {
      notify.error(problem, file.name);
      return;
    }
    const key = carKey;
    activeUploads.current += 1;
    setUploads(list => [...list, { uid, name: file.name, percent: 0 }]);
    try {
      const media = await wikiApi.uploadMedia(key, sectionId, file, percent =>
        // Прогресс приходит часто — без изменения процента не перерисовываем
        setUploads(list => (list.some(u => u.uid === uid && u.percent !== percent)
          ? list.map(u => (u.uid === uid ? { ...u, percent } : u))
          : list)),
      );
      batchChanged.current = true;
      if (currentKey.current !== wikiKeyString(key)) return;
      if (entryRef.current) {
        // Дописываем файл локально, а не перечитываем карточку после каждого из десятков файлов
        setEntry(prev => (prev && !prev.media.some(m => m.id === media.id)
          ? { ...prev, media: [...prev.media, media] }
          : prev));
      } else {
        // Карточки ещё не было — сервер создал её при первой загрузке
        await reloadEntry(key);
      }
    } catch (e) {
      notify.error(e, file.name);
    } finally {
      setUploads(list => list.filter(u => u.uid !== uid));
      finishUpload(key);
    }
  };

  const removeMedia = useCallback(async (mediaId: string) => {
    try {
      await wikiApi.deleteMedia(mediaId);
      setEntry(prev => (prev ? { ...prev, media: prev.media.filter(m => m.id !== mediaId) } : prev));
      onChangedRef.current();
    } catch (e) {
      notify.error(e);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const photos = useMemo(() => sectionMedia(entry, sectionId).filter(m => m.type === 'PHOTO'), [entry, sectionId]);
  const videos = useMemo(() => sectionMedia(entry, sectionId).filter(m => m.type === 'VIDEO'), [entry, sectionId]);

  const deleteButton = useCallback((item: WikiMedia | GalleryPhoto) => (
    <Popconfirm
      title="Удалить файл?"
      okText="Удалить"
      cancelText="Отмена"
      okButtonProps={{ danger: true }}
      onConfirm={() => removeMedia(item.id)}
    >
      <Button className={styles.mediaDelete} size="small" danger icon={<DeleteOutlined />} />
    </Popconfirm>
  ), [removeMedia]);

  return (
    <>
      <Divider orientation="left" className={styles.cardDivider}>Информация</Divider>

      {editing ? (
        <>
          {restored && conflict === null && (
            <Alert
              className={styles.draftNotice}
              type="info"
              showIcon
              message={`Восстановлен несохранённый текст от ${dayjs(restored.at).format('DD.MM.YYYY HH:mm')}`}
              action={<Button size="small" onClick={cancelEdit}>Не нужен</Button>}
            />
          )}
          {conflict !== null && (
            <Alert
              className={styles.draftNotice}
              type="warning"
              showIcon
              message="Раздел изменили, пока вы писали"
              description={(
                <>
                  <div>Ваш текст — в поле ниже. Перенесите в него нужное из новой версии: «Сохранить» заменит раздел вашим текстом.</div>
                  <div className={styles.conflictText}>{conflict || 'Раздел очистили'}</div>
                </>
              )}
              action={<Button size="small" onClick={cancelEdit}>Взять новую версию</Button>}
            />
          )}
          <Input.TextArea
            value={draft}
            onChange={e => setDraft(e.target.value)}
            autoSize={{ minRows: 8, maxRows: 30 }}
            placeholder={placeholder}
            disabled={polishing}
          />
          <div className={styles.editActions}>
            <div className={styles.polishActions}>
              <Button icon={<ThunderboltOutlined />} loading={polishing} disabled={!draft.trim()} onClick={polish}>
                Поправить нейросетью
              </Button>
              {beforePolish !== null && !polishing && (
                <Button icon={<UndoOutlined />} onClick={undoPolish}>Вернуть как было</Button>
              )}
            </div>
            {!!content && <Button onClick={cancelEdit}>Отмена</Button>}
            <Button type="primary" loading={saving} onClick={save} disabled={draft === content || polishing}>
              Сохранить
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className={styles.content}>{content}</div>
          <div className={styles.editActions}>
            <Button icon={<EditOutlined />} onClick={startEdit}>Редактировать</Button>
          </div>
        </>
      )}

      <Divider orientation="left" className={styles.cardDivider}>Товары</Divider>

      <WikiProducts carKey={carKey} sectionId={sectionId} entry={entry} setEntry={setEntry} onChanged={onChanged} />

      <Divider orientation="left" className={styles.cardDivider}>Фото и видео</Divider>

      <div className={styles.mediaHeader}>
        <span className={styles.mediaTitle}>
          {photos.length} фото · {videos.length} видео
        </span>
        <Upload
          multiple
          accept="image/*,video/*"
          showUploadList={false}
          customRequest={({ file }) => {
            const f = file as File & { uid: string };
            upload(f, f.uid);
          }}
        >
          <Button icon={<UploadOutlined />}>Загрузить</Button>
        </Upload>
      </div>

      {uploads.length > 0 && (
        <div className={styles.uploadProgress}>
          {uploads.map(u => (
            <div key={u.uid}>
              {u.name}
              <Progress percent={u.percent} size="small" />
            </div>
          ))}
        </div>
      )}

      {photos.length === 0 && videos.length === 0 && uploads.length === 0 && (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Файлов пока нет" />
      )}

      {photos.length > 0 && <WikiPhotoGallery photos={photos} renderActions={deleteButton} />}

      {videos.length > 0 && (
        <div className={cn(styles.videoGrid, { [styles.videoGridSpaced]: photos.length > 0 })}>
          {videos.map(v => (
            <div key={v.id} className={styles.mediaItem}>
              {deleteButton(v)}
              <video src={v.url} controls preload="metadata" playsInline />
            </div>
          ))}
        </div>
      )}
    </>
  );
};

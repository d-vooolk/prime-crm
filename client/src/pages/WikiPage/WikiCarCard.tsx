import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Spin, Tabs } from 'antd';
import dayjs from 'dayjs';
import cn from 'classnames';
import { RobotOutlined } from '@ant-design/icons';
import { wikiApi } from '@/api/wiki.api';
import { WikiEntry, WikiKey } from '@/types';
import { useNotify } from '@/hooks/useNotify';
import { useMissedWiki } from '@/hooks/useMissedWiki';
import { useOnPullRefresh } from '@/utils/pullRefresh';
import { useWikiSections } from '@/hooks/useWikiSections';
import { WikiSectionPanel, sectionContent, sectionMedia, wikiKeyString } from './WikiSectionPanel';
import { orderSections } from './sectionOrder';
import styles from './WikiPage.module.scss';

interface Props {
  carKey: WikiKey;
  title: string;
  /** Открытый раздел (из адреса, «general» — «Общее»); пусто — первый заполненный */
  sectionId?: string;
  onSectionChange: (sectionId: string | undefined) => void;
  /** Карточка изменилась — родитель обновляет список заполненных */
  onChanged: () => void;
}

const GENERAL = 'general';

/**
 * Шапка карточки: фото поколения из справочника на фоне, как в карточке записи.
 * Фото нет или не загрузилось — фирменный графитовый фон.
 */
const WikiCarHero: React.FC<{ carKey: WikiKey; title: string; meta?: React.ReactNode }> = ({ carKey, title, meta }) => {
  const [photo, setPhoto] = useState<'loading' | 'ready' | 'error'>('loading');
  const src = `/api/cars/photo/${carKey.markId}/${carKey.modelId}/${carKey.generationId}`;
  return (
    <div className={cn(styles.hero, { [styles.heroWithPhoto]: photo !== 'error' })}>
      {photo !== 'error' && (
        <img
          src={src}
          alt=""
          className={cn(styles.heroPhoto, { [styles.heroPhotoReady]: photo === 'ready' })}
          onLoad={() => setPhoto('ready')}
          onError={() => setPhoto('error')}
        />
      )}
      <div className={styles.heroShade} />
      <div className={styles.heroText}>
        <div className={styles.heroTitle}>{title}</div>
        {meta && <div className={styles.heroMeta}>{meta}</div>}
      </div>
    </div>
  );
};

/** Подсказка в пустом разделе «Для нейросети» */
const AI_PLACEHOLDER = 'Что знать нейросети про эту машину, когда она отвечает клиентам в Instagram: особые цены, '
  + 'что уточнить у клиента (тип фар, адаптив, ILS, лазерные), что не делаем, что проверить администратору. '
  + 'Например: «Bi-led: обычные LED-фары — 1300 р., адаптивные — 1500 р. Лазерные не делаем».';

/**
 * Карточка автомобиля в вики: «Общее» и разделы по видам работ (Настройки → Упущенная прибыль).
 * Заполненные разделы — зелёные и первыми (даже перед пустым «Общим»), пустые — красные в конце;
 * открывается первый заполненный. Раздел, по которому упущена премия, отмечен точкой — его и нужно заполнить.
 */
export const WikiCarCard: React.FC<Props> = ({ carKey, title, sectionId, onSectionChange, onChanged }) => {
  const notify = useNotify();
  const [entry, setEntry] = useState<WikiEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const { data: sections = [] } = useWikiSections();
  const { data: missed } = useMissedWiki();

  const { markId, modelId, generationId } = carKey;

  // Потянули вниз — карточка перечитывается, раздел открывается заново: недописанный текст вернёт черновик
  const [version, setVersion] = useState(0);
  const carKeyRef = useRef('');
  carKeyRef.current = `${markId}/${modelId}/${generationId}`;
  useOnPullRefresh(() => {
    wikiApi.getEntry({ markId, modelId, generationId })
      .then(data => {
        if (carKeyRef.current !== `${markId}/${modelId}/${generationId}`) return;
        setEntry(data);
        setVersion(v => v + 1);
      })
      .catch(e => notify.error(e));
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    wikiApi.getEntry({ markId, modelId, generationId })
      .then(data => !cancelled && setEntry(data))
      .catch(e => !cancelled && notify.error(e))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [markId, modelId, generationId, notify]);

  // Разделы этого авто, по которым упущена премия
  const missedSections = useMemo(() => new Set((missed?.employees ?? []).flatMap(e => e.items)
    .filter(i => i.brandId === markId && i.modelId === modelId && i.generationId === generationId)
    .map(i => i.sectionId)), [missed, markId, modelId, generationId]);

  const isFilled = (id: string | null) => !!sectionContent(entry, id).trim()
    || sectionMedia(entry, id).length > 0
    || !!entry?.products.some(p => (p.sectionId ?? null) === id);

  const panel = (id: string | null, placeholder: string) => (
    <WikiSectionPanel
      key={`${wikiKeyString(carKey)}/${id ?? GENERAL}/${version}`}
      carKey={carKey}
      sectionId={id}
      entry={entry}
      setEntry={setEntry}
      placeholder={placeholder}
      onChanged={onChanged}
    />
  );

  const generalPlaceholder = 'Снятие бампера и фар, рамки, обманки, особенности...';
  // «Для нейросети» — всегда последним и без цвета заполненности: он нужен не у каждой машины
  const tabs = [
    ...orderSections(
      [
        { key: GENERAL, id: null as string | null, name: 'Общее', placeholder: generalPlaceholder, forAi: false },
        ...sections.filter(s => !s.forAi).map(s => ({
          key: s.id, id: s.id as string | null, name: s.name, placeholder: `${s.name}: снятие, доступ, особенности, что важно знать...`, forAi: false,
        })),
      ],
      t => isFilled(t.id),
    ),
    ...sections.filter(s => s.forAi).map(s => ({
      key: s.id, id: s.id as string | null, name: s.name, placeholder: AI_PLACEHOLDER, forAi: true,
    })),
  ];
  // Раздел из адреса, иначе первый в списке — заполненный, если такой есть
  const activeKey = tabs.some(t => t.key === sectionId) ? sectionId! : tabs[0].key;

  return (
    <Card className={styles.carCard}>
      <Spin spinning={loading}>
        {/* key: при выборе другого авто состояние загрузки фото начинается заново */}
        <WikiCarHero
          key={wikiKeyString(carKey)}
          carKey={carKey}
          title={title}
          meta={entry?.updatedByName
            ? `Обновлено ${dayjs(entry.updatedAt).format('DD.MM.YYYY HH:mm')} · ${entry.updatedByName}`
            : undefined}
        />

        {/* Панели — после загрузки: пустой раздел сразу открывается на заполнение */}
        {!loading && (sections.length === 0 ? panel(null, generalPlaceholder) : (
          <Tabs
            className={styles.sectionTabs}
            activeKey={activeKey}
            // «Общее» пишем в адрес явно: без раздела открывается первый заполненный
            onChange={key => onSectionChange(key)}
            items={tabs.map(t => {
              const isMissed = !!t.id && missedSections.has(t.id);
              const filled = isFilled(t.id);
              if (t.forAi) {
                return {
                  key: t.key,
                  label: (
                    <span className={styles.sectionTab} title="Читает нейросеть, когда отвечает клиентам в Instagram">
                      <RobotOutlined /> {t.name}
                    </span>
                  ),
                  children: panel(t.id, t.placeholder),
                };
              }
              return {
                key: t.key,
                label: (
                  <span
                    className={cn(styles.sectionTab, filled ? styles.sectionTabFilled : styles.sectionTabEmpty)}
                    title={filled ? undefined : 'Раздел не заполнен'}
                  >
                    {t.name}
                    {isMissed && <span className={styles.sectionDotMissed} title="Упущена премия — заполните раздел" />}
                  </span>
                ),
                children: panel(t.id, t.placeholder),
              };
            })}
          />
        ))}
      </Spin>
    </Card>
  );
};

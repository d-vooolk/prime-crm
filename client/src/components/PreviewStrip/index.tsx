import React from 'react';
import cn from 'classnames';
import styles from './PreviewStrip.module.scss';

interface Props {
  /** Фото, которое показывает antd (с его увеличением и поворотом) */
  current: React.ReactNode;
  prevSrc?: string;
  nextSrc?: string;
}

/**
 * Лента просмотра фото: текущее фото и соседние по бокам, за краем экрана.
 * Её двигает пальцем utils/imagePreviewSwipe.ts (ищет по data-preview-strip),
 * так при листании соседнее фото выезжает следом, как в галерее vdf.by.
 */
export const PreviewStrip: React.FC<Props> = ({ current, prevSrc, nextSrc }) => (
  <div className={styles.strip} data-preview-strip>
    {prevSrc && (
      <div className={cn(styles.slide, styles.prev)}>
        <img src={prevSrc} alt="" className={cn('ant-image-preview-img', styles.neighbor)} draggable={false} />
      </div>
    )}
    {current}
    {nextSrc && (
      <div className={cn(styles.slide, styles.next)}>
        <img src={nextSrc} alt="" className={cn('ant-image-preview-img', styles.neighbor)} draggable={false} />
      </div>
    )}
  </div>
);

/** imageRender для Image.PreviewGroup: соседние кадры для ленты. urls — полные фото в порядке группы */
export const previewStrip = (urls: string[]) =>
  (node: React.ReactElement, { current }: { current?: number }) => {
    const i = current ?? 0;
    return <PreviewStrip current={node} prevSrc={urls[i - 1]} nextSrc={urls[i + 1]} />;
  };

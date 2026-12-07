import React from 'react';
import { PrinterOutlined } from '@ant-design/icons';
import { printPhoto } from '@/utils/print';
import styles from './PhotoPrintButton.module.scss';

interface Props {
  url: string;
  title?: string;
}

/** Кнопка печати фото — рядом с кнопками управления в просмотре antd (toolbarRender) */
export const PhotoPrintButton: React.FC<Props> = ({ url, title }) => (
  <button type="button" className={styles.button} onClick={() => printPhoto(url, title)} aria-label="Печать" title="Печать">
    <PrinterOutlined />
  </button>
);

/** toolbarRender для просмотра фото: кнопки antd и печать текущего фото */
export const toolbarWithPrint = (node: React.ReactElement, { image }: { image: { url: string; alt?: string } }) => (
  <div className={styles.toolbar}>
    {node}
    <PhotoPrintButton url={image.url} title={image.alt} />
  </div>
);

import React from 'react';
import { Form } from 'antd';
import cn from 'classnames';
import styles from './Block.module.scss';

interface BlockProps {
  title: string;
  extra?: React.ReactNode;
  children: React.ReactNode;
}

/** Блок окна записи: карточка с заголовком */
export const Block: React.FC<BlockProps> = ({ title, extra, children }) => (
  <section className={styles.block}>
    <header className={styles.header}>
      <h3 className={styles.title}>{title}</h3>
      {extra}
    </header>
    {children}
  </section>
);

/** Поля в ряд: сами переносятся, когда не помещаются */
export const Fields: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className={styles.fields}>{children}</div>
);

interface FieldProps {
  label: string;
  required?: boolean;
  /** Не заполнено: подпись под полем, к первому такому полю окно прокручивается */
  error?: string;
  wide?: boolean;
  children: React.ReactNode;
}

export const Field: React.FC<FieldProps> = ({ label, required, error, wide, children }) => (
  <Form.Item
    label={label}
    required={required}
    validateStatus={error ? 'error' : undefined}
    help={error}
    className={cn(styles.field, { [styles.wide]: wide })}
    data-invalid={error ? true : undefined}
  >
    {children}
  </Form.Item>
);

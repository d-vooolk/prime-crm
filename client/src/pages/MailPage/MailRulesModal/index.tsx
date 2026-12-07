import React, { useEffect, useState } from 'react';
import { Button, Empty, Form, Input, Modal, Popconfirm, Radio, Select, Spin, Tag } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { mailApi } from '@/api/mail.api';
import { mailKeys, useInvalidateMail, useMailRules } from '@/hooks/useMail';
import { useNotify } from '@/hooks/useNotify';
import { MailRule, MailRuleAction, MailRuleInput } from '@/types';
import styles from './MailRulesModal.module.scss';

/** Заготовка правила (например, из открытого письма: отправитель уже подставлен) */
export type MailRuleDraft = Partial<MailRuleInput>;

interface Props {
  open: boolean;
  /** Сразу открыть форму нового правила с этими полями */
  draft: MailRuleDraft | null;
  /** Подключённые ящики: больше одного — в правиле можно выбрать ящик */
  accounts: string[];
  onClose: () => void;
}

interface FormValues {
  account: string;
  fromContains?: string;
  subjectContains?: string;
  textContains?: string;
  action: MailRuleAction;
}

const ALL_BOXES = '';

export const ACTION_LABELS: Record<MailRuleAction, string> = {
  READ: 'Сразу прочитано',
  NOTIFICATIONS: 'В «Уведомления»',
};

const ACTION_HINTS: Record<MailRuleAction, string> = {
  READ: 'Письмо остаётся во «Входящих», но приходит прочитанным и без пуша',
  NOTIFICATIONS: 'Письмо уходит во вкладку «Уведомления»: без пуша и не в счётчике меню',
};

/**
 * Правила для входящих писем: отправитель, тема и/или текст письма содержат текст → «Сразу прочитано» или
 * «В уведомления». Новое или изменённое правило сразу применяется и к уже пришедшим письмам
 */
export const MailRulesModal: React.FC<Props> = ({ open, draft, accounts, onClose }) => {
  const { data: rules, isLoading } = useMailRules(open);
  const [form] = Form.useForm<FormValues>();
  /** null — форма скрыта, 'new' — новое правило, иначе id редактируемого */
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const notify = useNotify();
  const invalidate = useInvalidateMail();
  const queryClient = useQueryClient();

  const startEdit = (id: string, values: MailRuleDraft) => {
    form.setFieldsValue({
      account: values.account ?? ALL_BOXES,
      fromContains: values.fromContains ?? '',
      subjectContains: values.subjectContains ?? '',
      textContains: values.textContains ?? '',
      action: values.action ?? 'NOTIFICATIONS',
    });
    setEditing(id);
  };

  // Окно открыли из письма — сразу форма с отправителем
  useEffect(() => {
    if (!open) { setEditing(null); return; }
    if (draft) startEdit('new', draft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft]);

  const save = async () => {
    const values = await form.validateFields();
    const input: MailRuleInput = {
      // Один ящик — правило общее, чтобы работало и для ящика, подключённого позже
      account: accounts.length > 1 ? values.account || null : null,
      fromContains: values.fromContains?.trim() || null,
      subjectContains: values.subjectContains?.trim() || null,
      textContains: values.textContains?.trim() || null,
      action: values.action,
    };
    setSaving(true);
    try {
      const { applied } = await mailApi.saveRule(editing === 'new' ? null : editing, input);
      notify.toast.success(applied ? `Правило сохранено, применено к письмам: ${applied}` : 'Правило сохранено');
      setEditing(null);
      await Promise.all([queryClient.invalidateQueries({ queryKey: mailKeys.rules }), invalidate()]);
    } catch (e) {
      notify.error(e, 'Не удалось сохранить правило');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (rule: MailRule) => {
    try {
      await mailApi.deleteRule(rule.id);
      if (editing === rule.id) setEditing(null);
      await queryClient.invalidateQueries({ queryKey: mailKeys.rules });
    } catch (e) {
      notify.error(e, 'Не удалось удалить правило');
    }
  };

  const action = Form.useWatch('action', form);

  return (
    <Modal open={open} onCancel={onClose} title="Правила для входящих" footer={null} destroyOnHidden width={560}>
      <p className={styles.hint}>
        Письма, которые подходят под правило, приходят без пуша. Заполненные условия должны совпасть все
        сразу, регистр не важен. Новое правило сразу применяется и к уже пришедшим письмам.
      </p>

      <Spin spinning={isLoading}>
        {rules && rules.length === 0 && editing === null && (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Правил пока нет" />
        )}
        {rules && rules.length > 0 && (
          <ul className={styles.list}>
            {rules.map(rule => (
              <li key={rule.id} className={styles.rule}>
                <div className={styles.ruleText}>
                  {rule.fromContains && <div><span className={styles.label}>От:</span> {rule.fromContains}</div>}
                  {rule.subjectContains && <div><span className={styles.label}>Тема:</span> {rule.subjectContains}</div>}
                  {rule.textContains && <div><span className={styles.label}>Текст:</span> {rule.textContains}</div>}
                  <div className={styles.ruleMeta}>
                    <Tag color={rule.action === 'NOTIFICATIONS' ? 'blue' : 'default'}>{ACTION_LABELS[rule.action]}</Tag>
                    {accounts.length > 1 && <span className={styles.box}>{rule.account ?? 'все ящики'}</span>}
                  </div>
                </div>
                <Button type="text" icon={<EditOutlined />} onClick={() => startEdit(rule.id, rule)} aria-label="Изменить" />
                <Popconfirm
                  title="Удалить правило?"
                  description="Письма, которые уже попали под него, останутся где есть"
                  okText="Удалить"
                  onConfirm={() => remove(rule)}
                >
                  <Button type="text" danger icon={<DeleteOutlined />} aria-label="Удалить" />
                </Popconfirm>
              </li>
            ))}
          </ul>
        )}
      </Spin>

      {editing === null ? (
        <Button icon={<PlusOutlined />} onClick={() => startEdit('new', {})} block>Добавить правило</Button>
      ) : (
        <Form form={form} layout="vertical" className={styles.form} requiredMark={false}>
          <Form.Item
            name="fromContains"
            label="Отправитель содержит"
            extra="Адрес или имя — строка над текстом письма"
            dependencies={['subjectContains', 'textContains']}
            rules={[({ getFieldValue }) => ({
              validator: (_, v?: string) => (
                v?.trim() || getFieldValue('subjectContains')?.trim() || getFieldValue('textContains')?.trim()
                  ? Promise.resolve()
                  : Promise.reject(new Error('Укажите отправителя, тему или текст письма'))),
            })]}
          >
            <Input placeholder="например, noreply@shop.by" maxLength={300} allowClear />
          </Form.Item>
          <Form.Item
            name="subjectContains"
            label="Тема содержит"
            extra="Тема — жирная строка письма в списке и заголовок открытого письма"
          >
            <Input placeholder="например, выгрузка завершена" maxLength={300} allowClear />
          </Form.Item>
          <Form.Item
            name="textContains"
            label="Текст письма содержит"
            extra="Только содержимое письма, тема сюда не входит. Заполненное поле — дополнительное условие: правило сработает, лишь если текст тоже найден"
          >
            <Input placeholder="например, отчёт о выгрузке" maxLength={300} allowClear />
          </Form.Item>
          {accounts.length > 1 && (
            <Form.Item name="account" label="Ящик">
              <Select options={[{ value: ALL_BOXES, label: 'Все ящики' }, ...accounts.map(a => ({ value: a, label: a }))]} />
            </Form.Item>
          )}
          <Form.Item name="action" label="Что делать" extra={action && ACTION_HINTS[action]}>
            <Radio.Group
              optionType="button"
              options={(Object.keys(ACTION_LABELS) as MailRuleAction[]).map(a => ({ value: a, label: ACTION_LABELS[a] }))}
            />
          </Form.Item>
          <div className={styles.formActions}>
            <Button onClick={() => setEditing(null)}>Отмена</Button>
            <Button type="primary" loading={saving} onClick={save}>Сохранить</Button>
          </div>
        </Form>
      )}
    </Modal>
  );
};

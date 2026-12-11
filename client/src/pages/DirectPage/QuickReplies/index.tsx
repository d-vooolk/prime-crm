import React, { useMemo, useState } from 'react';
import { Button, Empty, Form, Input, Modal, Popconfirm, Popover, Spin, Tooltip } from 'antd';
import { EditOutlined, PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { IG_MESSAGE_MAX, IgQuickReply, instagramApi } from '@/api/instagram.api';
import { instagramKeys, useInstagramQuickReplies } from '@/hooks/useInstagram';
import { useNotify } from '@/hooks/useNotify';
import styles from './QuickReplies.module.scss';

interface QuickRepliesProps {
  disabled?: boolean;
  /** Выбранный ответ — в поле сообщения */
  onInsert: (text: string) => void;
}

interface QuickReplyForm {
  title: string;
  text: string;
}

/**
 * Быстрые ответы «Директа»: иконка в правом краю поля сообщения → список заготовок (поиск по названию
 * и тексту), клик вставляет текст в поле. Там же создание, правка и удаление — общие для всех менеджеров
 */
export const QuickReplies: React.FC<QuickRepliesProps> = ({ disabled, onInsert }) => {
  const notify = useNotify();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  // undefined — окно закрыто, null — новый ответ
  const [editing, setEditing] = useState<IgQuickReply | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<QuickReplyForm>();
  const { data: replies = [], isLoading } = useInstagramQuickReplies(open || editing !== undefined);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return replies;
    return replies.filter(r => r.title.toLowerCase().includes(q) || r.text.toLowerCase().includes(q));
  }, [replies, search]);

  const pick = (reply: IgQuickReply) => {
    onInsert(reply.text);
    setOpen(false);
    setSearch('');
  };

  const startEdit = (reply: IgQuickReply | null) => {
    setOpen(false);
    setEditing(reply);
  };

  const closeEdit = () => setEditing(undefined);

  const save = async (values: QuickReplyForm) => {
    setSaving(true);
    try {
      if (editing) await instagramApi.quickReplyUpdate(editing.id, values);
      else await instagramApi.quickReplyCreate(values);
      await qc.invalidateQueries({ queryKey: instagramKeys.quickReplies });
      closeEdit();
    } catch (e) {
      notify.error(e, 'Не удалось сохранить быстрый ответ');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    try {
      await instagramApi.quickReplyRemove(editing.id);
      await qc.invalidateQueries({ queryKey: instagramKeys.quickReplies });
      closeEdit();
    } catch (e) {
      notify.error(e, 'Не удалось удалить быстрый ответ');
    }
  };

  const content = (
    <div className={styles.panel}>
      <Input.Search
        placeholder="Поиск"
        allowClear
        value={search}
        onChange={e => setSearch(e.target.value)}
        size="small"
      />
      <div className={styles.list}>
        {isLoading ? (
          <div className={styles.loader}><Spin size="small" /></div>
        ) : !filtered.length ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={replies.length ? 'Ничего не найдено' : 'Быстрых ответов пока нет'}
          />
        ) : (
          filtered.map(r => (
            <div key={r.id} className={styles.item}>
              <button type="button" className={styles.pick} onClick={() => pick(r)}>
                <span className={styles.title}>{r.title}</span>
                <span className={styles.preview}>{r.text}</span>
              </button>
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                onClick={() => startEdit(r)}
                aria-label="Изменить быстрый ответ"
              />
            </div>
          ))
        )}
      </div>
      <Button size="small" icon={<PlusOutlined />} onClick={() => startEdit(null)} block>
        Новый быстрый ответ
      </Button>
    </div>
  );

  return (
    <>
      <Popover
        content={content}
        trigger="click"
        placement="topRight"
        open={open}
        onOpenChange={setOpen}
        arrow={false}
      >
        <Tooltip title={open ? undefined : 'Быстрые ответы'}>
          <Button
            type="text"
            size="small"
            icon={<ThunderboltOutlined />}
            disabled={disabled}
            className={styles.trigger}
            aria-label="Быстрые ответы"
          />
        </Tooltip>
      </Popover>

      <Modal
        open={editing !== undefined}
        title={editing ? 'Быстрый ответ' : 'Новый быстрый ответ'}
        onCancel={closeEdit}
        destroyOnHidden
        footer={[
          editing && (
            <Popconfirm key="remove" title="Удалить быстрый ответ?" onConfirm={remove}>
              <Button danger className={styles.removeButton}>Удалить</Button>
            </Popconfirm>
          ),
          <Button key="cancel" onClick={closeEdit}>Отмена</Button>,
          <Button key="save" type="primary" loading={saving} onClick={() => form.submit()}>Сохранить</Button>,
        ]}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={save}
          requiredMark={false}
          initialValues={{ title: editing?.title ?? '', text: editing?.text ?? '' }}
        >
          <Form.Item name="title" label="Название" rules={[{ required: true, whitespace: true, message: 'Введите название' }]}>
            <Input maxLength={100} placeholder="Например: Цена bi-led" />
          </Form.Item>
          <Form.Item name="text" label="Текст" rules={[{ required: true, whitespace: true, message: 'Введите текст' }]}>
            <Input.TextArea autoSize={{ minRows: 4, maxRows: 14 }} maxLength={IG_MESSAGE_MAX} showCount />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
};

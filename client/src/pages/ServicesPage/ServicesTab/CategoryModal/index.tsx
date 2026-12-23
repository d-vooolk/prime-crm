import React, { useEffect, useState } from 'react';
import { Form, Input, Modal } from 'antd';
import { servicesApi } from '@/api/services.api';
import { useNotify } from '@/hooks/useNotify';
import { useInvalidateReference } from '@/hooks/useReferenceData';
import { Category } from '@/types';

interface Props {
  open: boolean;
  /** Редактируемая категория; без неё — создание */
  category?: Category;
  onClose: () => void;
}

export const CategoryModal: React.FC<Props> = ({ open, category, onClose }) => {
  const [form] = Form.useForm<{ name: string }>();
  const [saving, setSaving] = useState(false);
  const notify = useNotify();
  const invalidate = useInvalidateReference();

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (category) form.setFieldsValue({ name: category.name });
  }, [open, category, form]);

  const handleSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (category) await servicesApi.updateCategory(category.id, { name: values.name });
      else await servicesApi.createCategory(values.name);
      notify.toast.success('Сохранено');
      await invalidate('serviceCategories');
      onClose();
    } catch (e) {
      notify.error(e, 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      onOk={handleSave}
      okButtonProps={{ loading: saving }}
      title={category ? 'Редактировать категорию' : 'Новая категория'}
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item label="Название" name="name" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
      </Form>
    </Modal>
  );
};

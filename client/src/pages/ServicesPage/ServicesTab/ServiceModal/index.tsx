import React, { useEffect, useState } from 'react';
import { Checkbox, Form, Input, InputNumber, Modal, Segmented, Select } from 'antd';
import { servicesApi } from '@/api/services.api';
import { useNotify } from '@/hooks/useNotify';
import { useInvalidateReference, useRepairTypes } from '@/hooks/useReferenceData';
import { Category, Service } from '@/types';
import { ItemSide, SIDE_OPTIONS } from '@/utils/itemSide';
import styles from './ServiceModal.module.scss';

interface Props {
  open: boolean;
  /** Редактируемая услуга; без неё — создание */
  service?: Service;
  /** Категория, в которую добавляют услугу */
  categoryId?: string;
  categories: Category[];
  onClose: () => void;
}

interface ServiceFormValues {
  name: string;
  categoryId: string;
  standardPrice: number;
  estimatedTime: number;
  hasEquipment?: boolean;
  isProduct?: boolean;
  isWarranty?: boolean;
  bySides?: boolean;
  defaultSide?: ItemSide;
  repairTypeId?: string | null;
}

export const ServiceModal: React.FC<Props> = ({ open, service, categoryId, categories, onClose }) => {
  const [form] = Form.useForm<ServiceFormValues>();
  const [saving, setSaving] = useState(false);
  const notify = useNotify();
  const invalidate = useInvalidateReference();
  const { data: repairTypes = [] } = useRepairTypes({ enabled: open });

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (service) {
      form.setFieldsValue({
        name: service.name,
        categoryId: service.categoryId,
        standardPrice: service.standardPrice,
        estimatedTime: service.estimatedTime,
        hasEquipment: service.hasEquipment ?? false,
        isProduct: service.isProduct ?? false,
        isWarranty: service.isWarranty ?? false,
        bySides: service.bySides ?? false,
        defaultSide: service.defaultSide ?? 'LEFT',
        repairTypeId: service.repairTypeId ?? null,
      });
    } else if (categoryId) {
      form.setFieldsValue({ categoryId });
    }
  }, [open, service, categoryId, form]);

  const handleSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const payload = { ...values, repairTypeId: values.repairTypeId ?? null };
      if (service) await servicesApi.updateService(service.id, payload);
      else await servicesApi.createService(payload);
      notify.toast.success('Сохранено');
      await invalidate('serviceCategories', 'repairTypes');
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
      title={service ? 'Редактировать услугу' : 'Новая услуга'}
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item label="Категория" name="categoryId" rules={[{ required: true }]}>
          <Select options={categories.map(c => ({ value: c.id, label: c.name }))} />
        </Form.Item>
        <Form.Item label="Название" name="name" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item label="Стандартная цена (₽)" name="standardPrice" rules={[{ required: true }]}>
          <InputNumber className={styles.fullWidth} min={0} />
        </Form.Item>
        <Form.Item label="Ориентировочное время (мин)" name="estimatedTime" rules={[{ required: true }]}>
          <InputNumber className={styles.fullWidth} min={0} step={15} />
        </Form.Item>
        <Form.Item
          label="Тип ремонта"
          name="repairTypeId"
          extra="По типу на странице записи для клиента показываются описание, фото и вопросы-ответы"
        >
          <Select
            allowClear
            placeholder="Не выбран"
            options={repairTypes.map(t => ({ value: t.id, label: t.name }))}
          />
        </Form.Item>
        <Form.Item name="hasEquipment" valuePropName="checked">
          <Checkbox>Услуга с сопутствующим оборудованием (Bi-Led модули)</Checkbox>
        </Form.Item>
        <Form.Item name="isProduct" valuePropName="checked">
          <Checkbox>Товар (не учитывается в зарплате сотрудников)</Checkbox>
        </Form.Item>
        <Form.Item
          name="isWarranty"
          valuePropName="checked"
          extra="Закрытая запись с этой услугой считается гарантийным возвратом: дашборд, антирейтинг и карточка сотрудника"
        >
          <Checkbox>Гарантийная работа</Checkbox>
        </Form.Item>
        <Form.Item
          name="bySides"
          valuePropName="checked"
          extra="В записи — переключатель Лево / Право / Пара, сторона пишется в заявке и акте"
        >
          <Checkbox>По сторонам</Checkbox>
        </Form.Item>
        <Form.Item noStyle dependencies={['bySides']}>
          {({ getFieldValue }) => getFieldValue('bySides') && (
            <Form.Item
              label="Сторона по умолчанию"
              name="defaultSide"
              initialValue="LEFT"
              extra="«Пара» — цена за пару, количество 1; если выбрать одну сторону, цена обнулится. Лево / Право — цена за сторону, пара — количество 2"
            >
              <Segmented<ItemSide> options={SIDE_OPTIONS} />
            </Form.Item>
          )}
        </Form.Item>
      </Form>
    </Modal>
  );
};

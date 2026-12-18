import React, { useState } from 'react';
import { Modal, Select } from 'antd';
import { authApi } from '@/api/auth.api';
import { useServicemen } from '@/hooks/useReferenceData';
import { useNotify } from '@/hooks/useNotify';
import { useAuthStore } from '@/store/authStore';
import { openAs } from '@/utils/switchUser';
import styles from './SwitchUserModal.module.scss';

interface Props {
  open: boolean;
  onClose: () => void;
}

/** Создатель: открыть CRM под любым работающим сотрудником — с его ролью и правами */
export const SwitchUserModal: React.FC<Props> = ({ open, onClose }) => {
  const me = useAuthStore(s => s.user);
  const { data: servicemen = [], isLoading } = useServicemen({ enabled: open });
  const [selected, setSelected] = useState<string>();
  const [loading, setLoading] = useState(false);
  const notify = useNotify();

  const options = servicemen
    .filter(s => me?.isMaster || s.id !== me?.id)
    .map(s => ({ value: s.id, label: s.role ? `${s.name} — ${s.role}` : s.name }));

  const handleOk = async () => {
    if (!selected) return;
    setLoading(true);
    try {
      const { token, user } = await authApi.impersonate(selected);
      openAs(token, user);
    } catch (e) {
      notify.error(e, 'Не удалось сменить пользователя');
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Сменить пользователя"
      okText="Открыть"
      cancelText="Отмена"
      onOk={handleOk}
      onCancel={onClose}
      okButtonProps={{ disabled: !selected, loading }}
      destroyOnHidden
    >
      <p className={styles.hint}>
        CRM откроется так, как её видит сотрудник. Действия сохранятся от его имени с пометкой, что вошли вы.
        Вернуться — кнопкой на плашке сверху.
      </p>
      <Select
        className={styles.select}
        showSearch
        optionFilterProp="label"
        placeholder="Сотрудник"
        loading={isLoading}
        options={options}
        value={selected}
        onChange={setSelected}
      />
    </Modal>
  );
};

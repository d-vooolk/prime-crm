import React, { useState } from 'react';
import { Switch, Tooltip } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { telephonyApi } from '@/api/telephony.api';
import { telephonyKeys, useMyLine } from '@/hooks/useTelephony';
import { useNotify } from '@/hooks/useNotify';
import styles from './MyLine.module.scss';

/** «Принимаю звонки» — своя линия в АТС. Логин не назначен или АТС не ответила — переключателя нет */
export const MyLine: React.FC = () => {
  const { data } = useMyLine();
  const qc = useQueryClient();
  const notify = useNotify();
  const [saving, setSaving] = useState(false);
  if (!data?.login || data.receiving === null) return null;

  const toggle = async (on: boolean) => {
    setSaving(true);
    try {
      await telephonyApi.setReceiving(on);
      await qc.invalidateQueries({ queryKey: telephonyKeys.myLine });
    } catch (e) {
      notify.error(e, 'Не удалось переключить приём звонков');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Tooltip title="Выключено — АТС не звонит на ваш телефон">
      <label className={styles.line}>
        <Switch checked={data.receiving} loading={saving} onChange={toggle} />
        Принимаю звонки
      </label>
    </Tooltip>
  );
};

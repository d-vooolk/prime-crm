import React from 'react';
import { Switch } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { telephonyApi } from '@/api/telephony.api';
import { telephonyKeys, useMyLine } from '@/hooks/useTelephony';
import { useNotify } from '@/hooks/useNotify';
import basic from '../BasicTab.module.scss';

/** Пуши о звонках у своего аккаунта (менеджер и выше, пока АТС включена) */
export const CallsSettings: React.FC = () => {
  const { data } = useMyLine();
  const qc = useQueryClient();
  const notify = useNotify();

  const toggle = async (on: boolean) => {
    try {
      await telephonyApi.setMuted(!on);
      await qc.invalidateQueries({ queryKey: telephonyKeys.myLine });
    } catch (e) {
      notify.error(e, 'Не удалось сохранить');
    }
  };

  return (
    <div className={basic.row}>
      <div>
        <div className={basic.label}>Уведомления о звонках</div>
        <div className={basic.hint}>Пуши о входящих и пропущенных — для этого аккаунта на всех устройствах</div>
      </div>
      <Switch checked={!(data?.muted ?? false)} onChange={toggle} disabled={!data} />
    </div>
  );
};

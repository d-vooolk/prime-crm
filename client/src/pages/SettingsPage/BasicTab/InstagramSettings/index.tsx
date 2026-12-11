import React from 'react';
import { Switch } from 'antd';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { instagramApi } from '@/api/instagram.api';
import { instagramKeys, useInstagramNotifications } from '@/hooks/useInstagram';
import { useNotify } from '@/hooks/useNotify';
import basic from '../BasicTab.module.scss';

/**
 * Instagram в базовых настройках (менеджер и выше): уведомления у своего аккаунта. Нейросеть — в своём
 * разделе (pages/AiPage)
 */
export const InstagramSettings: React.FC = () => {
  const notify = useNotify();
  const qc = useQueryClient();
  const { data: notifications } = useInstagramNotifications();

  const toggleNotifications = async (on: boolean) => {
    try {
      const result = await instagramApi.setNotifications(!on);
      qc.setQueryData(instagramKeys.notifications, result);
      qc.invalidateQueries({ queryKey: instagramKeys.unreadCount });
    } catch (e) {
      notify.error(e, 'Не удалось сохранить');
    }
  };

  return (
    <div className={basic.row}>
      <div>
        <div className={basic.label}>Уведомления из Instagram</div>
        <div className={basic.hint}>
          Пуши о сообщениях клиентов в «Директе» и счётчик в меню — для этого аккаунта на всех устройствах.
          Выключите, если вы не отвечаете клиентам. Ответы нейросети — в разделе <Link to="/settings?tab=ai&sub=settings">«Нейросеть»</Link>
        </div>
      </div>
      <Switch checked={!(notifications?.muted ?? false)} onChange={toggleNotifications} disabled={!notifications} />
    </div>
  );
};

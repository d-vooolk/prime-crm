import React, { useEffect } from 'react';
import { App, Button } from 'antd';
import { onPrintBlocked } from '@/utils/print';

const KEY = 'print-blocked';

/** Браузер заблокировал окно печати — говорим об этом и даём кнопку: по прямому нажатию окно откроется */
export const PrintBlockedNotice: React.FC = () => {
  const { notification } = App.useApp();

  useEffect(() => onPrintBlocked(retry => {
    notification.warning({
      key: KEY,
      message: 'Окно печати заблокировано',
      description: 'Документ не напечатан: браузер не дал открыть окно. Нажмите «Печать».',
      duration: 0,
      placement: 'topRight',
      btn: <Button type="primary" onClick={() => { notification.destroy(KEY); retry(); }}>Печать</Button>,
    });
  }), [notification]);

  return null;
};

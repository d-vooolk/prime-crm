import { useEffect } from 'react';
import { App } from 'antd';
import { setBackConfirm } from '@/utils/backClose';

/** Вопрос «Закрыть без сохранения?» для кнопки и свайпа «Назад» (utils/backClose) — в теме приложения */
export const BackGuard: React.FC = () => {
  const { modal } = App.useApp();
  useEffect(() => {
    setBackConfirm(({ title, okText, onOk }) => {
      modal.confirm({
        title,
        content: 'То, что вы ввели, не сохранится.',
        okText,
        okButtonProps: { danger: true },
        cancelText: 'Остаться',
        onOk,
      });
    });
    return () => setBackConfirm(null);
  }, [modal]);
  return null;
};

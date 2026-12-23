import React, { useState } from 'react';
import { Button, Card, Grid, Popconfirm, Switch } from 'antd';
import { LogoutOutlined, RollbackOutlined, UserSwitchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useUiStore } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { AppDeviceSettings } from '@/components/AppDeviceSettings';
import { BottomNavSettings } from './BottomNavSettings';
import { UiScaleSettings } from './UiScaleSettings';
import { InstagramSettings } from './InstagramSettings';
import { CallsSettings } from './CallsSettings';
import { SwitchUserModal } from './SwitchUserModal';
import { canSeeCalls, canSeeDirect, isCreatorOrAbove } from '@/utils/roles';
import { returnToOwnAccount } from '@/utils/switchUser';
import styles from './BasicTab.module.scss';

/**
 * Тема, масштаб (компьютер) или нижняя панель (телефон), приложение на телефоне, уведомления
 * и выход — доступно всем, включая сотрудников. Менеджерам и выше — ещё Instagram (уведомления, нейросеть).
 * Создателю — «Сменить пользователя»: CRM под любым сотрудником, возврат — «Вернуться» здесь или на плашке
 */
export const BasicTab: React.FC = () => {
  const { theme, toggleTheme } = useUiStore();
  const logout = useAuthStore(s => s.logout);
  const user = useAuthStore(s => s.user);
  const original = useAuthStore(s => s.originalAuth);
  const [switchOpen, setSwitchOpen] = useState(false);
  const navigate = useNavigate();
  const isMobile = !Grid.useBreakpoint().md;

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <Card>
      <div className={styles.row}>
        <div>
          <div className={styles.label}>Тёмная тема</div>
          <div className={styles.hint}>Переключить между светлой и тёмной темой</div>
        </div>
        <Switch checked={theme === 'dark'} onChange={toggleTheme} />
      </div>
      {isMobile ? <BottomNavSettings /> : <UiScaleSettings />}
      <AppDeviceSettings />
      {canSeeDirect(user) && <InstagramSettings />}
      {canSeeCalls(user) && <CallsSettings />}
      <div className={styles.footer}>
        <Popconfirm title="Выйти из системы?" onConfirm={handleLogout} okText="Выйти" cancelText="Отмена">
          <Button danger icon={<LogoutOutlined />}>Выйти из системы</Button>
        </Popconfirm>
        {original ? (
          <Button icon={<RollbackOutlined />} onClick={returnToOwnAccount}>Вернуться к {original.user.name}</Button>
        ) : isCreatorOrAbove(user) && (
          <Button icon={<UserSwitchOutlined />} onClick={() => setSwitchOpen(true)}>Сменить пользователя</Button>
        )}
      </div>
      <SwitchUserModal open={switchOpen} onClose={() => setSwitchOpen(false)} />
    </Card>
  );
};

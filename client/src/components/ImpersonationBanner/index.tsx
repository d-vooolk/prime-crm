import React from 'react';
import { Alert, Button } from 'antd';
import { useAuthStore } from '@/store/authStore';
import { returnToOwnAccount } from '@/utils/switchUser';
import styles from './ImpersonationBanner.module.scss';

/** Создатель открыл CRM под сотрудником — напоминание и возврат в свой аккаунт */
export const ImpersonationBanner: React.FC = () => {
  const user = useAuthStore(s => s.user);
  const original = useAuthStore(s => s.originalAuth);
  if (!original || !user) return null;
  return (
    <Alert
      banner
      type="info"
      className={styles.banner}
      message={`Вы в CRM как ${user.name}${user.role ? ` (${user.role})` : ''}`}
      action={<Button size="small" onClick={returnToOwnAccount}>Вернуться к {original.user.name}</Button>}
    />
  );
};

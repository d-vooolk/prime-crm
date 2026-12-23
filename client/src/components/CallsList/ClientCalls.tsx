import React, { useState } from 'react';
import { Button, Divider } from 'antd';
import { useAuthStore } from '@/store/authStore';
import { useCalls } from '@/hooks/useTelephony';
import { canSeeCalls } from '@/utils/roles';
import { CallsList } from './index';

const STEP = 5;

/** Звонки клиента в его карточке. АТС выключена или звонков нет — блока нет */
export const ClientCalls: React.FC<{ phone: string; className?: string }> = ({ phone, className }) => {
  const enabled = canSeeCalls(useAuthStore(s => s.user));
  const [pageSize, setPageSize] = useState(STEP);
  const { data } = useCalls({ page: 1, pageSize, phone }, enabled);
  if (!enabled || !data?.total) return null;
  return (
    <>
      <Divider orientation="left" className={className}>Звонки · {data.total}</Divider>
      <CallsList calls={data.data} compact />
      {data.total > pageSize && pageSize < 100 && (
        <Button type="link" size="small" onClick={() => setPageSize(s => Math.min(100, s + STEP * 3))}>Показать ещё</Button>
      )}
    </>
  );
};

import React from 'react';
import { Button } from 'antd';
import { PhoneOutlined } from '@ant-design/icons';
import { useMakeCall } from '@/hooks/useTelephony';

interface Props {
  phone: string;
  label?: string;
  type?: 'primary' | 'default';
}

/** «Позвонить» через АТС: клиент видит рабочий номер, разговор попадает в историю */
export const CallButton: React.FC<Props> = ({ phone, label = 'Позвонить', type = 'default' }) => {
  const { call, calling } = useMakeCall();
  return <Button type={type} icon={<PhoneOutlined />} loading={calling} onClick={() => call(phone)}>{label}</Button>;
};

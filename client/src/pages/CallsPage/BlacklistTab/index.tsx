import React, { useState } from 'react';
import { Button, Empty, Form, Input, List, Popconfirm, Spin } from 'antd';
import { telephonyApi } from '@/api/telephony.api';
import { LoadError } from '@/components/Shared/LoadError';
import { useBlacklist } from '@/hooks/useTelephony';
import { useNotify } from '@/hooks/useNotify';
import { formatCallPhone } from '@/utils/calls';
import page from '../CallsPage.module.scss';

/** Чёрный список самой АТС: заблокированный номер не дозвонится ни до кого */
export const BlacklistTab: React.FC = () => {
  const { data = [], isLoading, isError, error, refetch } = useBlacklist();
  const notify = useNotify();
  const [form] = Form.useForm<{ phone: string; comment?: string }>();
  const [saving, setSaving] = useState(false);

  const block = async ({ phone, comment }: { phone: string; comment?: string }) => {
    setSaving(true);
    try {
      await telephonyApi.block(phone, comment);
      form.resetFields();
      await refetch();
    } catch (e) {
      notify.error(e, 'Не удалось заблокировать номер');
    } finally {
      setSaving(false);
    }
  };

  const unblock = async (telnum: string) => {
    try {
      await telephonyApi.unblock(telnum);
      await refetch();
    } catch (e) {
      notify.error(e, 'Не удалось разблокировать номер');
    }
  };

  if (isError) return <LoadError title="Не удалось загрузить чёрный список" error={error} onRetry={() => refetch()} />;
  return (
    <>
      <Form form={form} className={page.filters} onFinish={block}>
        <Form.Item name="phone" noStyle rules={[{ required: true }]}>
          <Input className={page.search} inputMode="tel" placeholder="Телефон" maxLength={30} />
        </Form.Item>
        <Form.Item name="comment" noStyle>
          <Input className={page.search} placeholder="Почему (необязательно)" maxLength={200} />
        </Form.Item>
        <Button htmlType="submit" loading={saving}>Заблокировать</Button>
      </Form>
      {isLoading ? <div className={page.loader}><Spin /></div> : (
        <div className={page.panel}>
          <List
            dataSource={data}
            locale={{ emptyText: <Empty description="Заблокированных номеров нет" /> }}
            renderItem={n => (
              <List.Item
                actions={[
                  <Popconfirm key="unblock" title="Разблокировать номер?" okText="Да" cancelText="Нет" onConfirm={() => unblock(n.telnum)}>
                    <Button type="link" size="small">Разблокировать</Button>
                  </Popconfirm>,
                ]}
              >
                <List.Item.Meta
                  title={n.telnum.endsWith('*') ? `+${n.telnum}` : formatCallPhone(n.telnum)}
                  description={[n.comment, n.year ? `отклонено за год: ${n.year}` : null].filter(Boolean).join(' · ')}
                />
              </List.Item>
            )}
          />
        </div>
      )}
    </>
  );
};

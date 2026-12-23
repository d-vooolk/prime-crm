import React, { useEffect, useState } from 'react';
import { Button, Empty, Input, Pagination, Popconfirm, Segmented, Spin } from 'antd';
import { CalendarOutlined, SearchOutlined, StopOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { CallsFilter, telephonyApi } from '@/api/telephony.api';
import { CallsList } from '@/components/CallsList';
import { LoadError } from '@/components/Shared/LoadError';
import { telephonyKeys, useCalls } from '@/hooks/useTelephony';
import { useNotify } from '@/hooks/useNotify';
import { formatCallPhone } from '@/utils/calls';
import type { CallToRecord } from '../index';
import page from '../CallsPage.module.scss';

interface Props {
  onRecord: (call: CallToRecord) => void;
  onOpenClient: (clientId: string) => void;
}

const PAGE_SIZE = 30;

/** Все звонки: листает и ищет сервер */
export const HistoryTab: React.FC<Props> = ({ onRecord, onOpenClient }) => {
  const [type, setType] = useState<CallsFilter>('all');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const notify = useNotify();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useCalls({
    page: pageNo, pageSize: PAGE_SIZE, type, ...(search && { search }),
  });

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(text.trim()); setPageNo(1); }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const block = async (phone: string) => {
    try {
      await telephonyApi.block(phone);
      notify.toast.success('Номер в чёрном списке — дозвониться он больше не сможет');
      await qc.invalidateQueries({ queryKey: telephonyKeys.blacklist });
    } catch (e) {
      notify.error(e, 'Не удалось заблокировать номер');
    }
  };

  return (
    <>
      <div className={page.filters}>
        <Segmented<CallsFilter>
          value={type}
          onChange={v => { setType(v); setPageNo(1); }}
          options={[
            { value: 'all', label: 'Все' },
            { value: 'in', label: 'Входящие' },
            { value: 'out', label: 'Исходящие' },
            { value: 'missed', label: 'Пропущенные' },
          ]}
        />
        <Input
          className={page.search}
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Имя клиента или телефон"
          value={text}
          onChange={e => setText(e.target.value)}
        />
      </div>
      {isError ? (
        <LoadError title="Не удалось загрузить звонки" error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <div className={page.loader}><Spin /></div>
      ) : data.data.length === 0 ? (
        <Empty className={page.empty} description={search ? 'Ничего не найдено' : 'Звонков пока нет'} />
      ) : (
        <>
          <div className={page.panel}>
            <CallsList
              calls={data.data}
              onOpenClient={onOpenClient}
              actions={call => call.phone && (
                <>
                  <Button size="small" icon={<CalendarOutlined />} onClick={() => onRecord({ phone: call.phone, name: call.client?.name })}>
                    Записать
                  </Button>
                  {!call.client && (
                    <Popconfirm
                      title={`Заблокировать ${formatCallPhone(call.phone)}?`}
                      okText="Заблокировать"
                      cancelText="Отмена"
                      onConfirm={() => block(call.phone)}
                    >
                      <Button size="small" type="text" danger icon={<StopOutlined />}>Заблокировать</Button>
                    </Popconfirm>
                  )}
                </>
              )}
            />
          </div>
          {data.total > PAGE_SIZE && (
            <div className={page.pagination}>
              <Pagination current={pageNo} pageSize={PAGE_SIZE} total={data.total} onChange={setPageNo} showSizeChanger={false} />
            </div>
          )}
        </>
      )}
    </>
  );
};

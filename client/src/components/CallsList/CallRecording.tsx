import React, { useEffect, useState } from 'react';
import { Button } from 'antd';
import { PlayCircleOutlined } from '@ant-design/icons';
import { telephonyApi } from '@/api/telephony.api';
import { useNotify } from '@/hooks/useNotify';
import styles from './CallsList.module.scss';

/** Запись разговора: скачивается по нажатию, а не со списком */
export const CallRecording: React.FC<{ callId: string }> = ({ callId }) => {
  const notify = useNotify();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const load = async () => {
    setLoading(true);
    try {
      setUrl(URL.createObjectURL(await telephonyApi.recording(callId)));
    } catch (e) {
      notify.error(e, 'Не удалось открыть запись');
    } finally {
      setLoading(false);
    }
  };

  return url
    ? <audio className={styles.audio} src={url} controls autoPlay />
    : <Button size="small" icon={<PlayCircleOutlined />} loading={loading} onClick={load}>Прослушать</Button>;
};

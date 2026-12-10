import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, InputNumber, Modal, Spin, Table } from 'antd';
import { SearchOutlined, UploadOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { GlassPriceList, instagramApi } from '@/api/instagram.api';
import { instagramKeys, useAiGlass } from '@/hooks/useInstagram';
import { useNotify } from '@/hooks/useNotify';
import { LoadError } from '@/components/Shared/LoadError';
import { formatDateTime } from '@/utils/formatters';
import styles from './GlassPrices.module.scss';

type Row = GlassPriceList['rows'][number];

/**
 * Прайс стёкол поставщика (таблица «СТЕКЛА»): нейросеть берёт цену отсюда, если стекла нет в магазине
 * vdf.by; световоды и крышки из таблицы не продаются. Клиенту — (цена + наценка) $ за сторону по курсу Нацбанка, в рублях.
 * Новая таблица вставляется из Excel целиком и заменяет прежнюю
 */
export const GlassPrices: React.FC = () => {
  const notify = useNotify();
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useAiGlass();
  const [search, setSearch] = useState('');
  const [markup, setMarkup] = useState<number | null>(null);
  const [savingMarkup, setSavingMarkup] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (data) setMarkup(data.markupUsd);
  }, [data]);

  const rows = useMemo(() => {
    const words = search.trim().toUpperCase().split(/\s+/).filter(Boolean);
    if (!data || !words.length) return data?.rows ?? [];
    return data.rows.filter(r => words.every(w => r.name.toUpperCase().includes(w)));
  }, [data, search]);

  const saveMarkup = async () => {
    if (markup === null) return;
    setSavingMarkup(true);
    try {
      qc.setQueryData(instagramKeys.aiGlass, await instagramApi.aiGlassMarkup(markup));
      notify.toast.success('Наценка сохранена');
    } catch (e) {
      notify.error(e, 'Не удалось сохранить наценку');
    } finally {
      setSavingMarkup(false);
    }
  };

  const upload = async () => {
    setUploading(true);
    try {
      const result = await instagramApi.aiGlassReplace(pasteText);
      qc.setQueryData(instagramKeys.aiGlass, result);
      notify.toast.success(`Прайс обновлён: ${result.rows.length} строк`);
      setPasteOpen(false);
      setPasteText('');
    } catch (e) {
      notify.error(e, 'Не удалось обновить прайс');
    } finally {
      setUploading(false);
    }
  };

  if (isLoading) return <div className={styles.loader}><Spin /></div>;
  if (isError || !data) return <LoadError title="Не удалось загрузить прайс стёкол" error={error} onRetry={() => refetch()} />;

  return (
    <div className={styles.wrap}>
      <div className={styles.hint}>
        Нейросеть сначала ищет товар в магазине vdf.by и только если стекла там нет — берёт цену отсюда. По таблице
        продаются только стёкла: световоды — только с сайта, крышки фар не продаём. Клиенту — цена из таблицы плюс
        наценка, в долларах за одну сторону, по курсу Нацбанка{data.usdRate ? ` (сейчас ${data.usdRate})` : ''}, в рублях.
        {data.updatedAt && ` Обновлён ${formatDateTime(data.updatedAt)}${data.updatedByName ? `, ${data.updatedByName}` : ''}.`}
      </div>

      <div className={styles.toolbar}>
        <div className={styles.markup}>
          <span className={styles.hint}>Наценка, $ за сторону</span>
          <InputNumber value={markup} onChange={setMarkup} min={0} max={1000} step={5} />
          <Button loading={savingMarkup} disabled={markup === null || markup === data.markupUsd} onClick={saveMarkup}>
            Сохранить
          </Button>
        </div>
        <Button type="primary" icon={<UploadOutlined />} onClick={() => setPasteOpen(true)}>Обновить таблицу</Button>
      </div>

      <Input
        allowClear
        prefix={<SearchOutlined />}
        placeholder="Поиск: BMW E60, световод G30…"
        value={search}
        onChange={e => setSearch(e.target.value)}
      />

      <Table<Row>
        size="small"
        rowKey="id"
        dataSource={rows}
        pagination={{ pageSize: 50, showSizeChanger: false, hideOnSinglePage: true }}
        locale={{ emptyText: data.rows.length ? 'Ничего не найдено' : 'Прайс пуст — нажмите «Обновить таблицу»' }}
        columns={[
          { title: 'Название', dataIndex: 'name' },
          { title: 'Остаток', dataIndex: 'stock', width: 90, align: 'right' },
          { title: 'Цена, $', dataIndex: 'priceUsd', width: 90, align: 'right' },
          {
            title: 'Клиенту, р.', dataIndex: 'clientPrice', width: 110, align: 'right',
            render: (v: number | null) => v ?? '—',
          },
        ]}
      />

      <Modal
        open={pasteOpen}
        title="Обновить прайс стёкол"
        okText="Заменить таблицу"
        cancelText="Отмена"
        onOk={upload}
        okButtonProps={{ loading: uploading, disabled: !pasteText.trim() }}
        onCancel={() => setPasteOpen(false)}
        destroyOnHidden
      >
        <div className={styles.modalBody}>
          <div className={styles.hint}>
            Откройте таблицу в Excel, выделите всё (⌘A или Ctrl+A), скопируйте и вставьте сюда. Столбцы: название,
            остаток, цена в $ за сторону. Прежняя таблица заменится целиком
          </div>
          <Input.TextArea
            value={pasteText}
            onChange={e => setPasteText(e.target.value)}
            autoSize={{ minRows: 8, maxRows: 16 }}
            placeholder={'AUDI-A4-B6-(2000-2004)-L\t2\t30'}
          />
        </div>
      </Modal>
    </div>
  );
};

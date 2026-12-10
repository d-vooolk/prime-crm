import React, { useEffect, useState } from 'react';
import { Alert, Button, Input, InputNumber, Segmented, Select } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { AiReplyMode, instagramApi } from '@/api/instagram.api';
import { instagramKeys, useAiReplySettings } from '@/hooks/useInstagram';
import { useNotify } from '@/hooks/useNotify';
import styles from './AiSettings.module.scss';

const MODE_HINTS: Record<AiReplyMode, string> = {
  OFF: 'Нейросеть не отвечает. В диалоге можно попросить черновик кнопкой «Предложить ответ».',
  DRAFT: 'Через полминуты после сообщения клиента нейросеть пишет черновик над полем ввода в «Директе». Отправляет менеджер.',
  AUTO: 'Нейросеть отвечает клиентам сама в первые сутки после их сообщения. Если в диалоге отвечал человек — молчит 12 часов. Сложные случаи передаёт человеку с уведомлением, вопросы без ответа — в «Вопросы».',
};

/** Ответы нейросети в Instagram (раздел «Нейросеть», менеджер и выше): режим, модель, цены, знания и правила */
export const AiSettings: React.FC = () => {
  const notify = useNotify();
  const qc = useQueryClient();
  const { data: settings } = useAiReplySettings();
  const [mode, setMode] = useState<AiReplyMode>('OFF');
  const [model, setModel] = useState('');
  const [instructions, setInstructions] = useState('');
  const [biledPrice, setBiledPrice] = useState<number | null>(null);
  const [ownModulesPrice, setOwnModulesPrice] = useState<number | null>(null);
  const [inspectionStations, setInspectionStations] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setMode(settings.mode);
    setModel(settings.model);
    setInstructions(settings.instructions);
    setBiledPrice(settings.biledPrice);
    setOwnModulesPrice(settings.ownModulesPrice);
    setInspectionStations(settings.inspectionStations);
  }, [settings]);

  const dirty = !!settings && (mode !== settings.mode || model !== settings.model || instructions !== settings.instructions
    || biledPrice !== settings.biledPrice || ownModulesPrice !== settings.ownModulesPrice
    || inspectionStations !== settings.inspectionStations);
  const pricesValid = !!biledPrice && biledPrice > 0 && !!ownModulesPrice && ownModulesPrice > 0;

  const save = async () => {
    if (!biledPrice || !ownModulesPrice) return;
    setSaving(true);
    try {
      const result = await instagramApi.updateAiSettings({
        mode, model, instructions, biledPrice, ownModulesPrice, inspectionStations,
      });
      qc.setQueryData(instagramKeys.aiSettings, result);
      notify.toast.success('Настройки нейросети сохранены');
    } catch (e) {
      notify.error(e, 'Не удалось сохранить настройки нейросети');
    } finally {
      setSaving(false);
    }
  };

  if (!settings) return null;

  return (
    <div className={styles.ai}>
      <div className={styles.label}>Ответы нейросети в Instagram</div>
      {!settings.configured && (
        <Alert type="warning" showIcon message="На сервере нет ключа OpenRouter — нейросеть не работает" />
      )}
      <Segmented<AiReplyMode>
        value={mode}
        onChange={setMode}
        options={[
          { value: 'OFF', label: 'Выключено' },
          { value: 'DRAFT', label: 'Черновики' },
          { value: 'AUTO', label: 'Автоответ' },
        ]}
      />
      <div className={styles.hint}>{MODE_HINTS[mode]}</div>

      <div className={styles.field}>
        <div className={styles.hint}>Модель</div>
        <Select value={model} onChange={setModel} options={settings.models.map(m => ({ value: m.id, label: m.label }))} />
      </div>

      <div className={styles.prices}>
        <div className={styles.field}>
          <div className={styles.hint}>Bi-led двухчиповые под ключ, р.</div>
          <InputNumber value={biledPrice} onChange={setBiledPrice} min={1} max={100000} step={50} />
        </div>
        <div className={styles.field}>
          <div className={styles.hint}>Установка модулей клиента, р.</div>
          <InputNumber value={ownModulesPrice} onChange={setOwnModulesPrice} min={1} max={100000} step={50} />
        </div>
      </div>
      <div className={styles.hint}>
        Меняются по сезону. Адаптив +100, топовые модули +200, BMW X5 E70 и X6 E71 +100, одночиповые −100 бот
        считает от этой цены сам
      </div>

      <div className={styles.field}>
        <div className={styles.hint}>Станции ТО, где с модулями проходят без вопросов — по строке на адрес</div>
        <Input.TextArea
          value={inspectionStations}
          onChange={e => setInspectionStations(e.target.value)}
          autoSize={{ minRows: 1, maxRows: 6 }}
          maxLength={2000}
        />
      </div>

      <div className={styles.field}>
        <div className={styles.fieldHead}>
          <span className={styles.hint}>Знания и правила мастерской — гарантия, оплата, цены, чего не обещать</span>
          {instructions !== settings.defaultInstructions && (
            <Button type="link" size="small" onClick={() => setInstructions(settings.defaultInstructions)}>
              По умолчанию
            </Button>
          )}
        </div>
        <Input.TextArea
          value={instructions}
          onChange={e => setInstructions(e.target.value)}
          autoSize={{ minRows: 8, maxRows: 30 }}
          maxLength={50000}
        />
      </div>

      <div className={styles.footer}>
        <span className={styles.hint}>
          За 30 дней: ответов — {settings.last30Days.replies}, расход — ${settings.last30Days.cost.toFixed(2)}
        </span>
        <Button type="primary" loading={saving} disabled={!dirty || !pricesValid} onClick={save}>Сохранить</Button>
      </div>
    </div>
  );
};

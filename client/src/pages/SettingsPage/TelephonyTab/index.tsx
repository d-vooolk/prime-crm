import React, { useState } from 'react';
import { Alert, Button, Card, Form, Input, Popconfirm, Select, Spin, Switch, Typography } from 'antd';
import { useQueryClient } from '@tanstack/react-query';
import { TelephonySettings, TelephonySettingsPatch, telephonyApi } from '@/api/telephony.api';
import { authApi } from '@/api/auth.api';
import { LoadError } from '@/components/Shared/LoadError';
import { telephonyKeys, useTelephonyDirectory, useTelephonySettings } from '@/hooks/useTelephony';
import { useNotify } from '@/hooks/useNotify';
import { useAuthStore } from '@/store/authStore';
import { ROLES } from '@/utils/roles';
import { formatDateTime } from '@/utils/formatters';
import { TelephonyDirectoryEditor } from './TelephonyDirectoryEditor';
import styles from './TelephonyTab.module.scss';

const { Text } = Typography;

interface OptionRow { key: 'incomingPush' | 'routeToReceptionist' | 'aiEnabled'; label: string; hint: string }

const OPTIONS: OptionRow[] = [
  {
    key: 'incomingPush', label: 'Пуш о входящем звонке',
    hint: 'Кто звонит — уведомлением тому, у кого звонит телефон. Пропущенные приходят всегда. У себя отключить — Настройки → Базовые',
  },
  {
    key: 'routeToReceptionist', label: 'Звонок клиента — его мастеру-приёмщику',
    hint: 'CRM подсказывает АТС приёмщика последней записи. Сам перевод включается у номера в кабинете МТС',
  },
  {
    key: 'aiEnabled', label: 'Разбор разговоров нейросетью',
    hint: 'Расшифровка, итог и что делать дальше — для разговоров с записью от 20 секунд. Запись уходит в OpenRouter, это платно',
  },
];

/** Виртуальная АТС МТС (только Создатель). Выключена — раздела «Звонки», карточки звонка и кнопок нет ни у кого */
export const TelephonyTab: React.FC = () => {
  const { data: settings, isError, error, refetch } = useTelephonySettings();
  const qc = useQueryClient();
  const notify = useNotify();
  const [form] = Form.useForm<{ domain: string; apiKey?: string }>();
  const [saving, setSaving] = useState<string | null>(null);
  const connected = !!settings?.domain && !!settings.apiKeyMask;
  const directory = useTelephonyDirectory(connected);

  /** Возвращает true, если сохранилось */
  const save = async (key: string, patch: TelephonySettingsPatch) => {
    setSaving(key);
    try {
      qc.setQueryData<TelephonySettings>(telephonyKeys.settings, await telephonyApi.updateSettings(patch));
      return true;
    } catch (e) {
      notify.error(e, 'Не удалось сохранить');
      return false;
    } finally {
      setSaving(null);
    }
  };

  const toggle = async (enabled: boolean) => {
    if (!await save('enabled', { enabled })) return;
    // Меню и кнопки зависят от пользователя — у себя обновляем сразу, у остальных сервер пришлёт событие
    const token = useAuthStore.getState().token;
    const user = await authApi.me().catch(() => null);
    if (user && useAuthStore.getState().token === token) useAuthStore.getState().setUser(user);
    notify.toast.success(enabled ? 'АТС включена — в меню появился раздел «Звонки»' : 'АТС выключена, история звонков сохранена');
  };

  const connect = async ({ domain, apiKey }: { domain: string; apiKey?: string }) => {
    if (!await save('connect', { domain, ...(apiKey && { apiKey }) })) return;
    form.setFieldValue('apiKey', '');
    const { isSuccess } = await directory.refetch();
    if (isSuccess) notify.toast.success('АТС подключена');
  };

  const resetToken = async () => {
    try {
      qc.setQueryData(telephonyKeys.settings, await telephonyApi.resetToken());
      notify.toast.success('Новый ключ создан — вставьте его в кабинете МТС');
    } catch (e) {
      notify.error(e, 'Не удалось сменить ключ');
    }
  };

  if (isError) return <LoadError title="Не удалось загрузить настройки АТС" error={error} onRetry={() => refetch()} />;
  if (!settings) return <Card><Spin /></Card>;

  return (
    <div className={styles.stack}>
      <Card>
        <div className={styles.row}>
          <div>
            <div className={styles.label}>Виртуальная АТС</div>
            <div className={styles.hint}>
              Раздел «Звонки», карточка входящего и кнопки звонка — менеджерам и выше. Выключите — всё исчезнет, история останется
            </div>
          </div>
          <Switch checked={settings.enabled} loading={saving === 'enabled'} onChange={toggle} aria-label="Виртуальная АТС" />
        </div>
        {settings.enabled && !connected && (
          <Alert className={styles.alert} type="warning" showIcon message="АТС ещё не подключена — заполните адрес и ключ ниже" />
        )}
      </Card>

      <Card title="Подключение">
        <Form form={form} layout="vertical" initialValues={{ domain: settings.domain }} onFinish={connect}>
          <Form.Item
            name="domain" label="Адрес АТС" rules={[{ required: true, whitespace: true, message: 'Укажите адрес' }]}
            extra="Кабинет МТС → интеграция через API. Можно вставить ссылку целиком"
          >
            <Input placeholder="company.vats.mts.by" autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="apiKey" label="Ключ для авторизации в АТС"
            rules={[{ required: !settings.apiKeyMask, message: 'Укажите ключ' }]}
            extra={settings.apiKeyMask ? `Сохранён ключ ${settings.apiKeyMask}. Пустое поле — ключ не меняется` : 'Из того же раздела кабинета МТС'}
          >
            <Input.Password placeholder={settings.apiKeyMask ? 'Ключ сохранён' : undefined} autoComplete="off" />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={saving === 'connect' || directory.isFetching}>Сохранить и проверить</Button>
        </Form>
        {connected && directory.isError && (
          <LoadError title="АТС не подключилась" error={directory.error} onRetry={() => directory.refetch()} />
        )}

        <div className={styles.block}>
          <div className={styles.label}>Вставьте в кабинете МТС</div>
          <div className={styles.hint}>Адрес CRM — куда АТС сообщает о звонках, ключ CRM — чтобы мы знали, что это она</div>
          <div className={styles.copy}><span>Адрес CRM</span><Text code copyable>{settings.webhookUrl}</Text></div>
          <div className={styles.copy}>
            <span>Ключ CRM</span>
            <Text code copyable={{ text: settings.crmToken }}>{`••••${settings.crmToken.slice(-4)}`}</Text>
            <Popconfirm
              title="Сменить ключ?" description="Старый перестанет работать, пока не вставите новый в кабинете МТС"
              okText="Сменить" cancelText="Отмена" onConfirm={resetToken}
            >
              <Button type="link" size="small">Сменить</Button>
            </Popconfirm>
          </div>
        </div>

        <div className={styles.hint}>
          {settings.lastWebhookAt ? `Последнее сообщение от АТС: ${formatDateTime(settings.lastWebhookAt)}` : 'АТС ещё ничего не присылала'}
          {settings.lastSyncAt && ` · история сверена ${formatDateTime(settings.lastSyncAt)}`}
        </div>
        {settings.lastSyncError && (
          <Alert className={styles.alert} type="error" showIcon message={`История не загрузилась: ${settings.lastSyncError}`} />
        )}
      </Card>

      {directory.data && <TelephonyDirectoryEditor key={directory.dataUpdatedAt} directory={directory.data} />}

      <Card title="Возможности">
        <div className={styles.row}>
          <div>
            <div className={styles.label}>Кто слушает записи разговоров</div>
            <div className={styles.hint}>Он же видит расшифровку и итог. Запись включается в кабинете МТС</div>
          </div>
          <Select
            className={styles.select}
            value={settings.recordingsRole}
            loading={saving === 'recordingsRole'}
            onChange={recordingsRole => save('recordingsRole', { recordingsRole })}
            options={[
              { value: ROLES.CREATOR, label: 'Только Создатель' },
              { value: ROLES.DIRECTOR, label: 'Директор и выше' },
              { value: ROLES.MANAGER, label: 'Менеджер и выше' },
            ]}
          />
        </div>
        {OPTIONS.map(o => (
          <div key={o.key} className={styles.row}>
            <div>
              <div className={styles.label}>{o.label}</div>
              <div className={styles.hint}>
                {o.hint}
                {o.key === 'aiEnabled' && !settings.aiConfigured && '. Не задан ключ OPENROUTER_API_KEY'}
              </div>
            </div>
            <Switch
              checked={settings[o.key]}
              loading={saving === o.key}
              disabled={o.key === 'aiEnabled' && !settings.aiConfigured}
              onChange={on => save(o.key, { [o.key]: on })}
              aria-label={o.label}
            />
          </div>
        ))}
      </Card>
    </div>
  );
};

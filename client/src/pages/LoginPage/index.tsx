import React, { useEffect, useRef, useState } from 'react';
import { Form, Input, Button, Alert, type InputRef } from 'antd';
import MaskedInput from 'antd-mask-input';
import { useNavigate } from 'react-router-dom';
import { authApi } from '@/api/auth.api';
import { useAuthStore } from '@/store/authStore';
import { Logo } from '@/components/Logo';
import { DealCelebration } from '@/components/DealCelebration';
import { getErrorMessage } from '@/utils/errors';
import type { AuthUser } from '@/types';
import { greetingName, isFullPhone, normalizeCode, readSmsCode, waitKeyboardClosed } from './login.utils';
import styles from './LoginPage.module.scss';

const PHONE_MASK = '+375 (00) 000-00-00';
const CODE_LENGTH = 6;

/** Вход по номеру телефона: номер → код из SMS → вход (сервер — services/phoneLogin.service.ts) */
export const LoginPage: React.FC = () => {
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('+375 ');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // Вход удался: сначала анимация, потом расписание
  const [welcome, setWelcome] = useState<{ token: string; user: AuthUser } | null>(null);
  const codeInputRef = useRef<InputRef>(null);
  const { setAuth, logoutReason, clearLogoutReason } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);
  const waitLeft = Math.max(0, Math.ceil((retryAt - now) / 1000));

  // Причина выхода (сессия истекла, вход теперь по номеру) — до первой попытки входа
  const shownError = error ?? logoutReason;

  const requestCode = async () => {
    if (!isFullPhone(phone)) {
      setError('Введите номер полностью: +375 (XX) XXX-XX-XX');
      return;
    }
    setLoading(true);
    setError(null);
    setWarning(null);
    clearLogoutReason();
    try {
      const result = await authApi.requestCode(phone);
      setRetryAt(Date.now() + result.retryIn * 1000);
      setNow(Date.now());
      setWarning(result.warning ?? null);
      setCode('');
      setStep('code');
    } catch (e: unknown) {
      // Номер не привязан (404), повтор раньше времени и блокировка (429) — текст от сервера
      setError(getErrorMessage(e, 'Не получилось отправить код'));
    } finally {
      setLoading(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length < 4 || loading) return;
    // Клавиатура телефона закрывает пол-экрана — убираем её до анимации входа
    codeInputRef.current?.blur();
    setLoading(true);
    setError(null);
    try {
      const result = await authApi.verify(phone, value);
      await waitKeyboardClosed();
      setWelcome(result);
    } catch (e: unknown) {
      // Неверный код (401, сколько осталось попыток) и блокировка на сутки (429)
      setError(getErrorMessage(e, 'Ошибка входа'));
      setCode('');
      codeInputRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  // Android: код из SMS подставляется сам (WebOTP) и сразу отправляется
  useEffect(() => {
    if (step !== 'code') return;
    const ctrl = new AbortController();
    void readSmsCode(ctrl.signal).then((sms) => {
      if (sms && !ctrl.signal.aborted) onCodeChange(sms);
    });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ждём SMS один раз на каждый показ шага с кодом
  }, [step, retryAt]);

  const onCodeChange = (raw: string) => {
    const value = normalizeCode(raw, CODE_LENGTH);
    setCode(value);
    // Код из SMS введён целиком (или подставлен из SMS) — входим без нажатия кнопки
    if (value.length === CODE_LENGTH) void verify(value);
  };

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.logo}>
          <Logo className={styles.logoSvg} />
        </div>

        <h2 className={styles.title}>Вход в систему</h2>

        {shownError && <Alert className={styles.alert} type="error" showIcon message={shownError} />}
        {warning && step === 'code' && <Alert className={styles.alert} type="warning" showIcon message={warning} />}

        {step === 'phone' ? (
          <Form layout="vertical" onFinish={requestCode} size="large">
            <Form.Item label="Номер телефона">
              <MaskedInput
                mask={PHONE_MASK}
                value={phone}
                onChange={e => setPhone(e.target.value)}
                inputMode="tel"
                autoComplete="tel"
                placeholder="+375 (29) 000-00-00"
                autoFocus
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={loading} block className={styles.submit}>
              Получить код по SMS
            </Button>
          </Form>
        ) : (
          <Form layout="vertical" onFinish={() => verify()} size="large">
            <p className={styles.hint}>
              Код отправлен на <span className={styles.phone}>{phone}</span>
            </p>
            <Form.Item label="Код из SMS">
              <Input
                ref={codeInputRef}
                className={styles.code}
                value={code}
                onChange={e => onCodeChange(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                maxLength={CODE_LENGTH}
                autoFocus
              />
            </Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              loading={loading}
              disabled={code.length < 4}
              block
              className={styles.submit}
            >
              Войти
            </Button>
            <div className={styles.links}>
              <Button type="link" size="small" onClick={() => { setStep('phone'); setError(null); }}>
                Изменить номер
              </Button>
              <Button type="link" size="small" disabled={loading || waitLeft > 0} onClick={requestCode}>
                {waitLeft > 0 ? `Новый код через ${waitLeft} с` : 'Прислать код ещё раз'}
              </Button>
            </div>
          </Form>
        )}
      </div>

      {welcome && (
        <DealCelebration
          label={null}
          title={`Привет, ${greetingName(welcome.user.name)}`}
          caption={<span className={styles.welcome}>Добро пожаловать в <span className={styles.prime}>Prime</span></span>}
          holdMs={2600}
          onDone={() => {
            setAuth(welcome.token, welcome.user);
            navigate('/schedule', { replace: true });
          }}
        />
      )}
    </div>
  );
};

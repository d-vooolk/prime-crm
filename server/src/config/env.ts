/**
 * Переменные окружения. Секреты обязательны: без них сервер не стартует, а не подставляет
 * общеизвестные значения по умолчанию (раньше так можно было подделать токен).
 * Значения в проде — в .env рядом с docker-compose.yml, в разработке — server/.env.development.
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Не задана переменная окружения ${name}`);
  return value;
}

export const env = {
  get jwtSecret() { return required('JWT_SECRET'); },
  /** Мастер-доступ (без учётки сотрудника) — вход по этому номеру; пусто — мастер-доступа нет */
  get masterPhone() { return process.env.MASTER_PHONE || ''; },
  /** Хеш резервного кода входа (вместо кода из SMS, npm run login:backup-code); пусто — кода нет */
  get loginBackupCodeHash() { return process.env.LOGIN_BACKUP_CODE_HASH || ''; },
  get clientUrl() { return process.env.CLIENT_URL || 'http://localhost:3000'; },
  get port() { return Number(process.env.PORT) || 3001; },
  get isProd() { return process.env.NODE_ENV === 'production'; },
  // Тревожная кнопка (services/panic.service.ts). Не заданы — кнопка ничего не делает
  get panicPublicKey() { return process.env.PANIC_PUBLIC_KEY || ''; },
  get panicPinHash() { return process.env.PANIC_PIN_HASH || ''; },
  /** Куда класть зашифрованный архив (в проде — data/panic на хосте) */
  get panicDir() { return process.env.PANIC_DIR || ''; },
  /** Папка бэкапов хоста, смонтированная в контейнер; пусто — бэкапы не трогаем */
  get backupsDir() { return process.env.BACKUPS_DIR || ''; },
  /** Общий ключ с магазином vdf.by (routes/integrations.routes.ts); пусто — приём заказов выключен */
  get vdfIntegrationKey() { return process.env.VDF_INTEGRATION_KEY || ''; },
  /** Адрес магазина vdf.by — туда передаётся «Протокол AID» (CRM→VDF); пусто — не передаём */
  get vdfUrl() { return (process.env.VDF_URL || '').replace(/\/+$/, ''); },
  /** Общий ключ с сайтом prime-auto.by (заявки из формы); пусто — приём заявок выключен */
  get siteLeadsKey() { return process.env.SITE_LEADS_KEY || ''; },
  /**
   * Instagram Direct (вебхук /api/integrations/instagram/webhook). Секреты приложения Meta через
   * запятую — подпись вебхука сверяется с каждым; пусто — приём выключен. Проверочное слово —
   * то же, что в настройке вебхука в приложении Meta
   */
  get instagramAppSecrets() {
    return (process.env.INSTAGRAM_APP_SECRET || '').split(',').map(s => s.trim()).filter(Boolean);
  },
  get instagramVerifyToken() { return process.env.INSTAGRAM_VERIFY_TOKEN || ''; },
  /**
   * Ответы из раздела «Директ»: маркер системного пользователя приложения Meta (вход «единый»,
   * бессрочный) и id аккаунта Instagram, от имени которого пишем. Пусто — отправка выключена
   */
  get instagramAccessToken() { return process.env.INSTAGRAM_ACCESS_TOKEN || ''; },
  get instagramAccountId() { return process.env.INSTAGRAM_ACCOUNT_ID || ''; },
  /** Нейросеть для ответов в Instagram (services/instagramAi.service.ts) — ключ OpenRouter; пусто — бот выключен */
  get openrouterApiKey() { return process.env.OPENROUTER_API_KEY || ''; },
  /** Адрес страниц записи для клиента: ссылка в SMS — <адрес>/<код записи> */
  get publicRecordUrl() { return (process.env.PUBLIC_RECORD_URL || 'https://zapis.prime-auto.by').replace(/\/+$/, ''); },
  /**
   * Почтовые ящики (services/mail.service.ts): MAIL_* — первый, MAIL2_* — второй.
   * Ящик без логина или пароля не подключается; сервер у второго по умолчанию тот же, что у первого.
   * Отправка — по SMTP: сервер по умолчанию — IMAP-сервер с «smtp.» вместо «imap.», порт 465 (SSL)
   */
  get mailAccounts(): MailAccountConfig[] {
    const host = process.env.MAIL_IMAP_HOST || 'imap.beget.com';
    const port = Number(process.env.MAIL_IMAP_PORT) || 993;
    const smtpHost = process.env.MAIL_SMTP_HOST || smtpHostFor(host);
    const smtpPort = Number(process.env.MAIL_SMTP_PORT) || 465;
    const host2 = process.env.MAIL2_IMAP_HOST || host;
    return [
      {
        user: process.env.MAIL_USER || '',
        password: process.env.MAIL_PASSWORD || '',
        host,
        port,
        smtpHost,
        smtpPort,
        fromName: process.env.MAIL_FROM_NAME || '',
      },
      {
        user: process.env.MAIL2_USER || '',
        password: process.env.MAIL2_PASSWORD || '',
        host: host2,
        port: Number(process.env.MAIL2_IMAP_PORT) || port,
        smtpHost: process.env.MAIL2_SMTP_HOST || (process.env.MAIL2_IMAP_HOST ? smtpHostFor(host2) : smtpHost),
        smtpPort: Number(process.env.MAIL2_SMTP_PORT) || smtpPort,
        fromName: process.env.MAIL2_FROM_NAME || '',
      },
    ].filter(a => a.user && a.password);
  },
};

/** imap.hoster.by → smtp.hoster.by; сервер без «imap.» — тот же */
function smtpHostFor(imapHost: string) {
  return imapHost.replace(/^imap\./i, 'smtp.');
}

export interface MailAccountConfig {
  user: string;
  password: string;
  host: string;
  port: number;
  smtpHost: string;
  smtpPort: number;
  /** Имя отправителя в письмах из CRM; пусто — только адрес */
  fromName: string;
}

/** Проверка при старте — падаем сразу, а не на первом входе пользователя. */
export function assertEnv() {
  for (const name of ['DATABASE_URL', 'JWT_SECRET']) required(name);
}

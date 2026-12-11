/**
 * Хеш резервного кода входа (вводится вместо кода из SMS). Запускать на своём компьютере:
 *
 *   npm run login:backup-code
 *
 * Код вводится скрыто, в .env на сервере записывается только хеш (LOGIN_BACKUP_CODE_HASH).
 */
import { hashPanicPin, verifyPanicPin } from '../src/utils/panicCrypto';
import { askHidden } from './askHidden';

async function main() {
  const code = (await askHidden('Резервный код (4–6 цифр): ')).trim();
  if (!/^\d{4,6}$/.test(code)) throw new Error('Код — от 4 до 6 цифр');
  const again = (await askHidden('Повторите код: ')).trim();
  if (again !== code) throw new Error('Коды не совпадают');

  const hash = hashPanicPin(code);
  if (!verifyPanicPin(code, hash)) throw new Error('Сбой проверки хеша, запустите ещё раз');
  console.log(`\nВпишите в .env на сервере:\n\nLOGIN_BACKUP_CODE_HASH=${hash}\n`);
}

main().catch((e) => {
  console.error(`Ошибка: ${(e as Error).message}`);
  process.exit(1);
});

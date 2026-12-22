import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import { env } from '../config/env';
import { createPanicEncryptStream } from '../utils/panicCrypto';
import { planMirror, FileInfo } from './mirrorPlan';

/**
 * Шифрование копий для внешнего хранилища открытым ключом владельца (PANIC_PUBLIC_KEY).
 * Запускает .deploy/backup.sh внутри контейнера:
 *   node dist/cli/encryptBackup.js stream                 — stdin → зашифрованный stdout (дамп базы)
 *   node dist/cli/encryptBackup.js mirror <откуда> <куда>  — зашифрованная копия папки: только новые и
 *                                                           изменённые файлы, удалённые убираются
 * Расшифровка — npm run panic:decrypt -- <папка> (приватный ключ есть только у владельца).
 */
async function listFiles(root: string, dir = ''): Promise<FileInfo[]> {
  const entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (e): Promise<FileInfo[]> => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) return listFiles(root, rel);
    if (!e.isFile()) return [];
    // Файл могли удалить, пока собирали список
    const stat = await fs.promises.stat(path.join(root, rel)).catch(() => null);
    return stat ? [{ path: rel, mtimeMs: stat.mtimeMs }] : [];
  }));
  return nested.flat();
}

async function mirror(from: string, to: string) {
  await fs.promises.mkdir(to, { recursive: true });
  const { encrypt, remove } = planMirror(await listFiles(from), await listFiles(to));
  for (const { path: rel, mtimeMs } of encrypt) {
    const target = path.join(to, `${rel}.enc`);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    await pipeline(fs.createReadStream(path.join(from, rel)), createPanicEncryptStream(env.panicPublicKey), fs.createWriteStream(tmp));
    await fs.promises.utimes(tmp, new Date(), new Date(mtimeMs));
    await fs.promises.rename(tmp, target);
  }
  for (const rel of remove) await fs.promises.rm(path.join(to, rel), { force: true });
  console.log(`Зашифровано файлов: ${encrypt.length}, удалено: ${remove.length}`);
}

async function main() {
  const [mode, from, to] = process.argv.slice(2);
  if (!env.panicPublicKey) throw new Error('Не задан PANIC_PUBLIC_KEY');
  if (mode === 'stream') await pipeline(process.stdin, createPanicEncryptStream(env.panicPublicKey), process.stdout);
  else if (mode === 'mirror' && from && to) await mirror(from, to);
  else throw new Error('Использование: encryptBackup.js stream | mirror <откуда> <куда>');
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

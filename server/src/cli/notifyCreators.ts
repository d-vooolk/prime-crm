import { prisma } from '../prisma/client';
import { pushService } from '../services/push.service';

/** Пуш создателям из скриптов хоста (.deploy/backup.sh): node dist/cli/notifyCreators.js "Заголовок" "Текст" */
async function main() {
  const [title, body] = process.argv.slice(2);
  if (!title || !body) throw new Error('Использование: notifyCreators.js "Заголовок" "Текст"');
  await pushService.sendToCreators({ title, body, url: '/settings', tag: 'server-alert' });
  await prisma.$disconnect();
}

main().then(() => process.exit(0), err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

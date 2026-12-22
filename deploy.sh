#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

# После обновления скрипт перезапускает сам себя: иначе bash доиграет старую версию,
# уже открытую до git reset, и изменения в deploy.sh сработают только со следующего деплоя
if [ -z "${DEPLOY_UPDATED:-}" ]; then
  echo "→ Pulling latest changes..."
  git fetch origin main
  git reset --hard origin/main
  DEPLOY_UPDATED=1 exec bash "$SCRIPT_DIR/deploy.sh" "$@"
fi

# Бэкап не перед деплоем, а в 03:30 по времени сервера (Минск): база — каждую ночь, data/uploads —
# в ночь на понедельник (день проверяет backup.sh)
echo "→ Backup cron..."
cat > /etc/cron.d/prime-crm-backup <<CRON
SHELL=/bin/bash
30 3 * * * root bash $SCRIPT_DIR/.deploy/backup.sh >> /var/log/prime-crm-backup.log 2>&1
* * * * * root bash $SCRIPT_DIR/.deploy/remote-wipe.sh >> /var/log/prime-crm-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/prime-crm-backup
# Раньше бэкап стоял в crontab root — убираем, чтобы не запускался дважды
crontab -l 2>/dev/null | grep -v '.deploy/backup.sh' | crontab - || true

echo "→ Rebuilding and restarting containers..."
# --wait: ждём, пока сервер ответит на проверку живости (миграции и старт). Не поднялся — деплой не удался
if ! docker compose up --build -d --wait --wait-timeout 300; then
  echo "✗ Контейнеры не поднялись. Последние строки лога сервера:"
  docker compose logs --tail 60 server
  exit 1
fi

echo "→ Cleaning up unused images..."
docker image prune -f
# Кеш сборок старше недели: сам он не чистится и рос до десятков гигабайт
docker builder prune -f --filter until=168h

echo "✓ Deploy complete"

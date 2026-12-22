#!/bin/bash
# После тревожной кнопки сервер ставит флаг в папке бэкапов — удаляем с внешнего хранилища
# НЕзашифрованные копии (базу и файлы). Зашифрованные (*.enc, uploads-enc/) остаются: без приватного
# ключа владельца их не открыть. Запускает cron раз в минуту; без флага сразу выходит.
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/prime-crm}"
BACKUP_DIR="${BACKUP_DIR:-/root/backups/prime-crm}"
FLAG="$BACKUP_DIR/.wipe-remote"
[ -f "$FLAG" ] || exit 0

# Прошлый запуск ещё удаляет
exec 9>/var/lock/prime-crm-remote-wipe.lock
flock -n 9 || exit 0

log() { echo "[$(date '+%F %T')] $*"; }
REMOTE="$(grep -E '^BACKUP_RCLONE_REMOTE=' "$APP_DIR/.env" | cut -d= -f2- || true)"
if [ -z "$REMOTE" ]; then rm -f "$FLAG"; exit 0; fi

# Мимо корзины Google Диска. Папки может не быть — это не ошибка; сбой сети — повтор через минуту
OPTS=(--drive-use-trash=false)
remote_dirs="$(rclone lsf --dirs-only "$REMOTE")"
if grep -qx 'db/' <<<"$remote_dirs"; then rclone delete "${OPTS[@]}" --include '*.sql.gz' "$REMOTE/db/"; fi
if grep -qx 'uploads/' <<<"$remote_dirs"; then rclone purge "${OPTS[@]}" "$REMOTE/uploads/"; fi
rm -f "$FLAG"
log "Незашифрованные внешние копии удалены: $REMOTE"

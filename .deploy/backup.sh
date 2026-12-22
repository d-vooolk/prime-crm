#!/bin/bash
# Бэкап CRM: дамп базы — каждую ночь, снимок загруженных файлов (фото/видео вики и записей) — раз в
# неделю, в ночь на понедельник. Копия с файлами в другой день: WITH_FILES=1 bash .deploy/backup.sh
# Запускается cron'ом на сервере (/etc/cron.d/prime-crm-backup, его ставит deploy.sh).
#
# Хранение (схема «дед-отец-сын»), чтобы не забивать диск и при этом иметь глубокую историю:
#   daily/   — последние 7 копий
#   weekly/  — по понедельникам, последние 5 недель
#   monthly/ — первая копия месяца, последние 12 месяцев
# Дамп базы весит ~1 МБ, так что вся история базы занимает десятки мегабайт.
# Файлы копируются rsync'ом с жёсткими ссылками на предыдущий снимок: неизменившиеся
# фото не дублируются, каждый снимок занимает место только под новые файлы.
#
# Сбой любого шага — пуш создателям.
# Если задан RCLONE_REMOTE (например "yadisk:prime-crm-backup"), дамп базы и снимок файлов
# дополнительно копируются на внешнее хранилище — защита от потери самого сервера.
set -Eeuo pipefail

APP_DIR="${APP_DIR:-/var/www/prime-crm}"
BACKUP_DIR="${BACKUP_DIR:-/root/backups/prime-crm}"
KEEP_DAILY="${KEEP_DAILY:-7}"
KEEP_WEEKLY="${KEEP_WEEKLY:-5}"
KEEP_MONTHLY="${KEEP_MONTHLY:-12}"

# Внешнее хранилище и прочие настройки можно задать в .env рядом с docker-compose.yml
if [ -f "$APP_DIR/.env" ]; then
  RCLONE_REMOTE="${RCLONE_REMOTE:-$(grep -E '^BACKUP_RCLONE_REMOTE=' "$APP_DIR/.env" | cut -d= -f2- || true)}"
  # 1 — внешние копии шифруются открытым ключом владельца (PANIC_PUBLIC_KEY). Включать, только
  # когда приватный ключ точно на руках: без него эти копии не открыть
  ENCRYPT_REMOTE="${ENCRYPT_REMOTE:-$(grep -E '^BACKUP_ENCRYPT_REMOTE=' "$APP_DIR/.env" | cut -d= -f2- || true)}"
fi

STAMP="$(date +%Y%m%d_%H%M%S)"
if [ -z "${WITH_FILES:-}" ]; then
  if [ "$(date +%u)" = "1" ]; then WITH_FILES=1; else WITH_FILES=0; fi
fi
mkdir -p "$BACKUP_DIR"/{daily,weekly,monthly,files}

log() { echo "[$(date '+%F %T')] $*"; }

cd "$APP_DIR"

# Копия не удалась — пуш создателям: в лог на сервере никто не смотрит
notify_failure() {
  log "ОШИБКА: $1"
  docker compose exec -T server node dist/cli/notifyCreators.js "Резервная копия не сделана" "$1" </dev/null || log "Пуш об ошибке не отправлен"
}
STAGE="дамп базы"
trap 'notify_failure "Сбой на шаге: $STAGE. Подробности — /var/log/prime-crm-backup.log на сервере"' ERR

# ─── База ───────────────────────────────────────────
DUMP="$BACKUP_DIR/daily/prime_crm_$STAMP.sql.gz"
# Сначала во временный файл: оборванный дамп не должен выглядеть как удачный
docker compose exec -T postgres pg_dump -U postgres --no-owner prime_crm | gzip > "$DUMP.tmp"
# Пустой или битый архив — ошибка, старые бэкапы при этом не трогаем
gzip -t "$DUMP.tmp"
if [ "$(stat -c %s "$DUMP.tmp")" -lt 10000 ]; then
  rm -f "$DUMP.tmp"; notify_failure "Дамп базы подозрительно маленький, копирование прервано"; exit 1
fi
mv "$DUMP.tmp" "$DUMP"
log "База: $DUMP ($(du -h "$DUMP" | cut -f1))"

[ "$(date +%u)" = "1" ] && cp "$DUMP" "$BACKUP_DIR/weekly/"
# Первая копия месяца: 1-го числа копия могла не сделаться
compgen -G "$BACKUP_DIR/monthly/prime_crm_$(date +%Y%m)*" >/dev/null || cp "$DUMP" "$BACKUP_DIR/monthly/"

# ─── Файлы ──────────────────────────────────────────
if [ "$WITH_FILES" = "1" ]; then
STAGE="снимок файлов"
SNAP="$BACKUP_DIR/files/$STAMP"
LAST="$(ls -1d "$BACKUP_DIR"/files/*/ 2>/dev/null | tail -1 || true)"
if [ -n "$LAST" ]; then
  rsync -a --delete --link-dest="$LAST" "$APP_DIR/data/uploads/" "$SNAP/"
else
  rsync -a "$APP_DIR/data/uploads/" "$SNAP/"
fi
log "Файлы: $SNAP"
fi

# ─── Ротация ────────────────────────────────────────
# Новые — по имени (в нём дата и время), а не по дате изменения: rsync переносит на снимок дату
# самой папки uploads, она у всех снимков одна, и удалялся только что созданный
STAGE="удаление старых копий"
rotate() { # каталог, сколько оставить
  ls -1 "$1" 2>/dev/null | sort -r | tail -n +"$(( $2 + 1 ))" | while read -r f; do rm -rf "${1:?}/$f"; done
}
rotate "$BACKUP_DIR/daily" "$KEEP_DAILY"
rotate "$BACKUP_DIR/weekly" "$KEEP_WEEKLY"
rotate "$BACKUP_DIR/monthly" "$KEEP_MONTHLY"
# Снимков файлов — столько же, сколько копий в daily: жёсткие ссылки делают их почти бесплатными
rotate "$BACKUP_DIR/files" "$KEEP_DAILY"

# ─── Внешнее хранилище ──────────────────────────────
STAGE="копирование на внешнее хранилище"
if [ -n "${RCLONE_REMOTE:-}" ] && command -v rclone >/dev/null; then
  if [ "${ENCRYPT_REMOTE:-}" = "1" ]; then
    # /app/uploads и /app/backups — те же папки хоста внутри контейнера (docker-compose.yml)
    docker compose exec -T server node dist/cli/encryptBackup.js stream < "$DUMP" > "$BACKUP_DIR/remote.tmp"
    mv "$BACKUP_DIR/remote.tmp" "$BACKUP_DIR/$(basename "$DUMP").enc"
    rclone moveto "$BACKUP_DIR/$(basename "$DUMP").enc" "$RCLONE_REMOTE/db/$(basename "$DUMP").enc"
    log "База зашифрована и скопирована в $RCLONE_REMOTE"
    if [ "$WITH_FILES" = "1" ]; then
      docker compose exec -T server node dist/cli/encryptBackup.js mirror /app/uploads /app/backups/uploads-enc </dev/null
      rclone sync "$BACKUP_DIR/uploads-enc/" "$RCLONE_REMOTE/uploads-enc/"
      log "Зашифрованные файлы синхронизированы с $RCLONE_REMOTE"
    fi
  else
    rclone copy "$DUMP" "$RCLONE_REMOTE/db/"
    log "База скопирована в $RCLONE_REMOTE"
    if [ "$WITH_FILES" = "1" ]; then
      rclone sync "$APP_DIR/data/uploads/" "$RCLONE_REMOTE/uploads/"
      log "Файлы синхронизированы с $RCLONE_REMOTE"
    fi
  fi
  # На внешнем хранилище держим дампы за 90 дней
  rclone delete "$RCLONE_REMOTE/db/" --min-age 90d || true
fi

log "Готово"

#!/bin/bash
# Daily backup of the rates database: pg_dump, a cheap integrity check, age encryption to a public
# key (the private key stays off the server), then an upload to Backblaze B2 when it is configured.
#
# Runs as the database owner from sui-lending-rates-backup.service. Retention of the uploaded copies
# is the bucket's own lifecycle rules per prefix (daily/, weekly/, monthly/). A key that may only
# write can still be allowed to delete (Backblaze's "Write Only" keys are); object lock on the
# bucket prevents that. Restore: see "Backups" in docs/deploy.md.
set -euo pipefail
umask 077

DB=${BACKUP_DB:-lending_rates}
DIR=${BACKUP_DIR:-/srv/sui-lending-rates/backups}
RECIPIENT_FILE=${BACKUP_RECIPIENT_FILE:-/etc/sui-lending-rates/backup-recipient.txt}
RCLONE_CONFIG=${BACKUP_RCLONE_CONFIG:-/etc/sui-lending-rates/rclone.conf}
REMOTE=${BACKUP_REMOTE:-b2:sui-lending-rates}
STATUS=${BACKUP_STATUS:-/srv/sui-lending-rates/run/backup-last.json}
KEEP_LOCAL=${BACKUP_KEEP_LOCAL:-3}

stamp=$(date -u +%Y%m%dT%H%M%SZ)
name="$DB-$stamp.dump.age"
work="$DIR/.work-$stamp.dump"
trap 'rm -f "$work"' EXIT

# The dump stays unencrypted on the volume only while it is checked, then it is removed.
pg_dump -h /var/run/postgresql -d "$DB" -Fc --lock-wait-timeout=60s -f "$work"
pg_restore -l "$work" >/dev/null
age -R "$RECIPIENT_FILE" -o "$DIR/$name.part" "$work"
mv "$DIR/$name.part" "$DIR/$name"
rm -f "$work"

uploaded=()
if [ -s "$RCLONE_CONFIG" ]; then
  up() { rclone --config "$RCLONE_CONFIG" copyto --no-check-dest --retries 3 "$DIR/$name" "$REMOTE/$1/$name"; uploaded+=("$1"); }
  up daily
  [ "$(date -u +%u)" = 7 ] && up weekly
  [ "$(date -u +%d)" = 01 ] && up monthly
fi

# Keep a few copies on the volume too, for a fast restore after a mistake rather than a lost disk.
ls -1t "$DIR"/"$DB"-*.dump.age | tail -n +"$((KEEP_LOCAL + 1))" | xargs -r rm -f

size=$(stat -c %s "$DIR/$name")
printf '{"finishedAt":"%s","file":"%s","bytes":%s,"uploaded":"%s"}\n' \
  "$(date -u +%FT%TZ)" "$name" "$size" "${uploaded[*]:-none}" > "$STATUS"
echo "backup ok file=$name bytes=$size uploaded=${uploaded[*]:-none}"

#!/usr/bin/env bash
# Database backup: one compressed dump per run, old ones deleted.
#   DATABASE_URL=...  BACKUP_DIR=/var/backups/cite237  KEEP_DAYS=14  scripts/backup.sh
# Restore (into an EMPTY database):  gunzip -c <file>.sql.gz | psql "$DATABASE_URL"
# Run daily from cron, and copy BACKUP_DIR off the server (e.g. to R2/S3) — a backup on the same disk is not a backup.
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p "$BACKUP_DIR"
file="$BACKUP_DIR/cite237-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
tmp="$file.partial"
pg_dump --no-owner --no-privileges --format=plain "$DATABASE_URL" | gzip -9 > "$tmp"
gzip -t "$tmp"
mv "$tmp" "$file"
find "$BACKUP_DIR" -name 'cite237-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "backup ok: $file ($(du -h "$file" | cut -f1))"

#!/usr/bin/env bash
# Erstellt ein konsistentes Backup von Stalwart (E-Mails & Konfiguration),
# Webmail-SQLite-Datenbank (Signaturen, 2FA, Weiterleitungen, Audit-Log) und .env.
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/opt/sitcode-mail}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/sitcode-mail}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
TARGET_DIR="${BACKUP_ROOT}/${TIMESTAMP}"

mkdir -p "$TARGET_DIR"
chmod 700 "$BACKUP_ROOT" "$TARGET_DIR"

echo "[backup] Starte Sitcode Mail Backup nach ${TARGET_DIR}..."

cd "$PROJECT_DIR"

# 1. Konfigurationsdateien sichern
cp -a stalwart/config.json "${TARGET_DIR}/stalwart-config.json"
if [ -f .env ]; then
  cp -a .env "${TARGET_DIR}/env.bak"
  chmod 600 "${TARGET_DIR}/env.bak"
fi

# 2. Docker-Volumes sichern (nutzt bereits lokal vorhandenes Stalwart-Image ohne zusätzlichen Pull)
STALWART_VOL=$(docker inspect -f '{{ range .Mounts }}{{ if eq .Destination "/opt/stalwart/data" }}{{ .Name }}{{ end }}{{ end }}' sitcode-stalwart 2>/dev/null | tr -d '[:space:]' || true)
STALWART_VOL="${STALWART_VOL:-sitcode-mail_stalwart_data}"
WEBMAIL_VOL=$(docker inspect -f '{{ range .Mounts }}{{ if eq .Destination "/app/data" }}{{ .Name }}{{ end }}{{ end }}' sitcode-webmail 2>/dev/null | tr -d '[:space:]' || true)
WEBMAIL_VOL="${WEBMAIL_VOL:-sitcode-mail_webmail_data}"

echo "[backup] Stoppe Container kurzzeitig für konsistente RocksDB/SQLite-Sicherung..."
docker compose stop stalwart webmail

trap 'docker compose start stalwart webmail 2>/dev/null || docker compose start stalwart' EXIT

docker run --rm --user 0:0 --entrypoint sh \
  -v "${STALWART_VOL}:/source:ro" \
  -v "${TARGET_DIR}:/backup" \
  stalwartlabs/stalwart:v1.3.1 -c "tar czf /backup/stalwart-data.tar.gz -C /source ."

docker run --rm --user 0:0 --entrypoint sh \
  -v "${WEBMAIL_VOL}:/source:ro" \
  -v "${TARGET_DIR}:/backup" \
  stalwartlabs/stalwart:v1.3.1 -c "tar czf /backup/webmail-data.tar.gz -C /source ."

echo "[backup] Starte Container wieder..."
docker compose start stalwart webmail 2>/dev/null || docker compose start stalwart
trap - EXIT

# 3. Checksummen erzeugen
(cd "$TARGET_DIR" && sha256sum stalwart-data.tar.gz webmail-data.tar.gz > SHA256SUMS)

# 4. Alte Backups bereinigen
find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime +"$RETENTION_DAYS" -exec rm -rf {} +

echo "[backup] Fertig! Sicherung liegt unter: ${TARGET_DIR}"
ls -lh "$TARGET_DIR"

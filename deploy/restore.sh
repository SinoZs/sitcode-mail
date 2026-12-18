#!/usr/bin/env bash
# Stellt ein zuvor mit deploy/backup.sh erstelltes Sitcode-Mail-Backup wieder her.
# Verwendung: sudo ./deploy/restore.sh /var/backups/sitcode-mail/YYYYMMDD-HHMMSS
set -euo pipefail

BACKUP_DIR="${1:-}"
PROJECT_DIR="${PROJECT_DIR:-/opt/sitcode-mail}"

if [ -z "$BACKUP_DIR" ] || [ ! -d "$BACKUP_DIR" ]; then
  echo "Verwendung: $0 <pfad-zum-backup-verzeichnis>"
  exit 1
fi

if [ ! -f "${BACKUP_DIR}/stalwart-data.tar.gz" ] || [ ! -f "${BACKUP_DIR}/webmail-data.tar.gz" ]; then
  echo "FEHLER: Backup-Archive fehlen in ${BACKUP_DIR}."
  exit 1
fi

if [ -f "${BACKUP_DIR}/SHA256SUMS" ]; then
  echo "[restore] Prüfe Checksummen..."
  (cd "$BACKUP_DIR" && sha256sum -c SHA256SUMS)
fi

cd "$PROJECT_DIR"

STALWART_VOL=$(docker inspect -f '{{ range .Mounts }}{{ if eq .Destination "/opt/stalwart/data" }}{{ .Name }}{{ end }}{{ end }}' sitcode-stalwart 2>/dev/null | tr -d '[:space:]' || true)
STALWART_VOL="${STALWART_VOL:-sitcode-mail_stalwart_data}"
WEBMAIL_VOL=$(docker inspect -f '{{ range .Mounts }}{{ if eq .Destination "/app/data" }}{{ .Name }}{{ end }}{{ end }}' sitcode-webmail 2>/dev/null | tr -d '[:space:]' || true)
WEBMAIL_VOL="${WEBMAIL_VOL:-sitcode-mail_webmail_data}"

echo "[restore] Stoppe Container..."
docker compose stop stalwart webmail

echo "[restore] Stelle Stalwart-Daten wieder her (Volume: ${STALWART_VOL})..."
docker run --rm --user 0:0 --entrypoint sh \
  -v "${STALWART_VOL}:/target" \
  -v "${BACKUP_DIR}:/backup:ro" \
  stalwartlabs/stalwart:v1.3.1 -c "rm -rf /target/* && tar xzf /backup/stalwart-data.tar.gz -C /target && chown -R 2000:2000 /target"

echo "[restore] Stelle Webmail-Daten wieder her (Volume: ${WEBMAIL_VOL})..."
docker run --rm --user 0:0 --entrypoint sh \
  -v "${WEBMAIL_VOL}:/target" \
  -v "${BACKUP_DIR}:/backup:ro" \
  stalwartlabs/stalwart:v1.3.1 -c "rm -rf /target/* && tar xzf /backup/webmail-data.tar.gz -C /target && chown -R 1001:1001 /target"

if [ -f "${BACKUP_DIR}/env.bak" ] && [ ! -f "${PROJECT_DIR}/.env" ]; then
  cp -a "${BACKUP_DIR}/env.bak" "${PROJECT_DIR}/.env"
  chmod 600 "${PROJECT_DIR}/.env"
fi

echo "[restore] Starte Dienste wieder..."
docker compose up -d
echo "[restore] Wiederherstellung abgeschlossen."

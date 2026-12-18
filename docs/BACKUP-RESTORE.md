# Backup- und Wiederherstellungsanleitung – Sitcode Mail

## 1. Manuelles Backup erstellen

```bash
cd /opt/sitcode-mail
sudo ./deploy/backup.sh
```

Das Skript:
1. Stoppt `stalwart` und `webmail` für wenige Sekunden, damit RocksDB und SQLite konsistent gesichert werden.
2. Packt beide Docker-Volumes (`stalwart_data`, `webmail_data`) sowie `stalwart/config.json` und `.env` (mit `chmod 600`) nach `/var/backups/sitcode-mail/YYYYMMDD-HHMMSS/`.
3. Erzeugt `SHA256SUMS` zur Integritätsprüfung und löscht Backups, die älter als 14 Tage sind (`RETENTION_DAYS=14`).
4. Startet die Container automatisch wieder.

## 2. Automatisches tägliches Backup (Cronjob)

```bash
sudo crontab -e
```

Eintrag für täglich 03:15 Uhr:

```cron
15 3 * * * /opt/sitcode-mail/deploy/backup.sh >> /var/log/sitcode-mail-backup.log 2>&1
```

*Empfehlung:* Synchronisiere `/var/backups/sitcode-mail/` zusätzlich verschlüsselt auf einen externen Speicher (z. B. Strato HiDrive, Hetzner Storage Box oder S3 via `rclone` / `restic`).

## 3. Wiederherstellung (Restore)

```bash
cd /opt/sitcode-mail
sudo ./deploy/restore.sh /var/backups/sitcode-mail/YYYYMMDD-HHMMSS
```

Das Skript prüft zuerst die SHA-256-Checksummen, stoppt die Dienste, stellt beide Volumes sauber wieder her und startet den Stack neu.

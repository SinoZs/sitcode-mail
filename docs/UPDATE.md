# Update-Anleitung – Sitcode Mail

## 1. Vorbereitung (immer zuerst Backup!)

```bash
cd /opt/sitcode-mail
sudo ./deploy/backup.sh
```

## 2. Webmail-Anwendung aktualisieren

```bash
cd /opt/sitcode-mail
git pull --ff-only
docker compose build webmail
docker compose up -d webmail
curl -fsS http://127.0.0.1:3100/api/health
```

## 3. Stalwart Mailserver aktualisieren

1. Release Notes von Stalwart prüfen (`https://github.com/stalwartlabs/stalwart/releases`).
2. Image-Tag in `docker-compose.yml` gezielt auf die neue getestete Version setzen (kein unkontrolliertes `:latest`).
3. Container aktualisieren:

```bash
docker compose pull stalwart
docker compose up -d stalwart
docker compose logs --tail=50 stalwart
```

## 4. Rollback nach fehlerhaftem Update

```bash
cd /opt/sitcode-mail
git checkout <vorheriger-commit>
sudo ./deploy/restore.sh /var/backups/sitcode-mail/<letztes-backup>
```

# Installationsanleitung – Sitcode Mail (Strato Ubuntu VPS)

Diese Anleitung installiert **Sitcode Mail** parallel zur laufenden Website `https://sitcode.de` unter `/opt/sitcode-mail`, ohne bestehende Dienste (`sitcode` auf Port 3000, `caddy` auf 80/443) zu beeinträchtigen.

## 1. Vorabprüfung des Servers (rein lesend)

```bash
chmod +x deploy/check-server.sh
sudo ./deploy/check-server.sh
```

Prüfe dabei besonders:
- Mindestens 2 GB freier RAM und 10 GB freier Festplattenspeicher.
- Ports `25`, `465`, `587`, `993`, `3100` und `8080` sind frei.
- Ausgehende Verbindungen auf Port `25` sind bei Strato freigeschaltet.

## 2. Docker & Docker Compose installieren (falls noch nicht vorhanden)

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo systemctl enable --now docker
```

## 3. Projektverzeichnis anlegen & `.env` konfigurieren

```bash
sudo mkdir -p /opt/sitcode-mail
cd /opt/sitcode-mail
git clone <REPO_URL> .
cp .env.example .env
chmod 600 .env
```

Generiere sichere Secrets und trage sie in `.env` ein:

```bash
openssl rand -hex 32      # -> SESSION_SECRET
openssl rand -base64 24   # -> INITIAL_ADMIN_PASSWORD & STALWART_ADMIN_PASSWORD
```

## 4. Erstmaliges Bootstrap von Stalwart (Domain `sitcode.de` & `simonschanz@sitcode.de`)

Starte Stalwart einmalig im Recovery-Modus, führe das idempotente Bootstrap-Skript aus und starte danach den gesamten Stack im Normalbetrieb:

```bash
# 1. Recovery-Passwort temporär erzeugen
RECOVERY_PW=$(openssl rand -hex 16)

# 2. Stalwart kurz im Recovery-Modus starten
docker compose run -d --rm --name sitcode-bootstrap \
  -p 127.0.0.1:8080:8080 \
  -e STALWART_RECOVERY_MODE=1 \
  -e "STALWART_RECOVERY_ADMIN=admin:${RECOVERY_PW}" \
  stalwart --config /opt/stalwart/etc/config.json

# 3. Bootstrap ausführen (legt sitcode.de, simonschanz@sitcode.de, Listener & DKIM an)
set -a && source .env && set +a
STALWART_URL=http://127.0.0.1:8080 \
BOOTSTRAP_USER=admin \
BOOTSTRAP_PASSWORD="$RECOVERY_PW" \
node stalwart/bootstrap.mjs

# 4. Recovery-Container beenden
docker stop sitcode-bootstrap
```

## 5. Stack im Produktivbetrieb starten

```bash
docker compose up -d --build
docker compose ps
```

Prüfe die Health Checks:
```bash
curl -fsS http://127.0.0.1:3100/api/health
```

## 6. Firewall (UFW) für Mail-Ports öffnen

```bash
sudo ufw allow 25/tcp    # Eingehendes SMTP
sudo ufw allow 465/tcp   # SMTPS (Submission)
sudo ufw allow 587/tcp   # SMTP STARTTLS (Submission)
sudo ufw allow 993/tcp   # IMAPS
sudo ufw status
```

*Hinweis:* Port `3100` (Webmail) und Port `8080` (Stalwart-Management) sind ausschließlich an `127.0.0.1` gebunden und dürfen NICHT in UFW freigegeben werden.

## 7. DNS setzen & Caddy um `mail.sitcode.de` erweitern

1. Zuerst die DNS-Einträge gemäß [docs/DNS-KONFIGURATION.md](DNS-KONFIGURATION.md) setzen (insbesondere A-Record `mail.sitcode.de -> 194.164.194.48`).
2. Prüfen, dass `dig +short A mail.sitcode.de` tatsächlich `194.164.194.48` zurückgibt (kein CNAME!).
3. Erst danach den Block aus `deploy/Caddyfile.sitcode-mail` an `/etc/caddy/Caddyfile` anhängen und Caddy prüfen & neu laden:

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak
sudo tee -a /etc/caddy/Caddyfile < /opt/sitcode-mail/deploy/Caddyfile.sitcode-mail
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

4. Website-Verfügbarkeit und Webmail verifizieren:
```bash
curl -I https://sitcode.de
curl -I https://mail.sitcode.de/login
```

## 8. Dokumentierter Rollback-Prozess

Falls Probleme auftreten, bleibt `sitcode.de` jederzeit unberührt. Vollständiger Rollback von Sitcode Mail:

```bash
# 1. Caddyfile wiederherstellen
sudo mv /etc/caddy/Caddyfile.bak /etc/caddy/Caddyfile
sudo systemctl reload caddy

# 2. Mail-Container stoppen (Daten-Volumes bleiben erhalten!)
cd /opt/sitcode-mail && docker compose down

# 3. Optional Mail-Ports in UFW wieder schließen
sudo ufw delete allow 25/tcp
sudo ufw delete allow 465/tcp
sudo ufw delete allow 587/tcp
sudo ufw delete allow 993/tcp
```

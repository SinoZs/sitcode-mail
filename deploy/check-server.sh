#!/usr/bin/env bash
# Vorabprüfung des Strato V-Servers vor der Installation von Sitcode Mail.
# Nimmt KEINE Änderungen am System vor (rein lesend).
set -euo pipefail

echo "=== 1. Betriebssystem & Kernel ==="
cat /etc/os-release | grep -E '^(PRETTY_NAME|VERSION_ID)='
uname -r

echo ""
echo "=== 2. Ressourcen (CPU, RAM, Festplatte) ==="
nproc
free -h
df -h / /opt

echo ""
echo "=== 3. Docker & Reverse Proxy (Caddy / Nginx) ==="
command -v docker && docker --version || echo "Docker: NICHT installiert"
docker compose version 2>/dev/null || echo "Docker Compose: NICHT installiert"
systemctl is-active caddy 2>/dev/null && echo "Caddy: aktiv" || echo "Caddy: nicht aktiv"
systemctl is-active nginx 2>/dev/null && echo "Nginx: aktiv" || echo "Nginx: nicht aktiv"
systemctl is-active sitcode 2>/dev/null && echo "Website sitcode.de (systemd): aktiv" || true

echo ""
echo "=== 4. Belegte Ports (25, 80, 443, 465, 587, 993, 3000, 3100, 8080) ==="
ss -tulpn | grep -E ':(25|80|443|465|587|993|3000|3100|8080)\b' || echo "Keine Konflikte auf diesen Ports."

echo ""
echo "=== 5. Firewall (UFW) ==="
ufw status verbose 2>/dev/null || echo "UFW nicht aktiv oder keine Rechte."

echo ""
echo "=== 6. Test ausgehender SMTP-Verbindung über Port 25 ==="
if timeout 5 bash -c 'echo QUIT | nc -w 3 gmail-smtp-in.l.google.com 25' 2>/dev/null | head -n 1; then
  echo "OK: Ausgehender Port 25 ist erreichbar."
else
  echo "WARNUNG: Ausgehender Port 25 blockiert oder Timeout – bitte bei Strato prüfen/freischalten lassen."
fi

#!/usr/bin/env bash
# Synchronisiert das automatisch von Caddy erneuerte Let's-Encrypt-Zertifikat
# für mail.sitcode.de in Stalwart (für IMAPS 993, SMTPS 465 & STARTTLS 25/587).
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/opt/sitcode-mail}"
MAIL_HOSTNAME="${MAIL_HOSTNAME:-mail.sitcode.de}"
CADDY_CERT_DIR="${CADDY_CERT_DIR:-/var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/${MAIL_HOSTNAME}}"
CERT_FILE="${CADDY_CERT_DIR}/${MAIL_HOSTNAME}.crt"
KEY_FILE="${CADDY_CERT_DIR}/${MAIL_HOSTNAME}.key"

if [ ! -f "$CERT_FILE" ] || [ ! -f "$KEY_FILE" ]; then
  echo "[sync-tls] Caddy-Zertifikat für ${MAIL_HOSTNAME} nicht gefunden (${CERT_FILE})."
  exit 0
fi

set -a && source "${PROJECT_DIR}/.env" && set +a

python3 - "$CERT_FILE" "$KEY_FILE" "$MAIL_HOSTNAME" <<'PY'
import base64, json, os, sys, urllib.request

cert_file, key_file, hostname = sys.argv[1], sys.argv[2], sys.argv[3]
cert_pem = open(cert_file).read()
key_pem = open(key_file).read()

auth = base64.b64encode(
    f"{os.environ['STALWART_ADMIN_USER']}:{os.environ['STALWART_ADMIN_PASSWORD']}".encode()
).decode()

def jmap(calls):
    req = urllib.request.Request(
        "http://127.0.0.1:8080/jmap/",
        data=json.dumps({"using": ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"], "methodCalls": calls}).encode(),
        headers={"Authorization": f"Basic {auth}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode())["methodResponses"]

existing = jmap([["x:Certificate/get", {}, "g1"]])[0][1].get("list", [])
match = next((c for c in existing if hostname in (c.get("subjectAlternativeNames") or {})), None)

if match:
    jmap([["x:Certificate/set", {"update": {match["id"]: {
        "certificate": {"@type": "Text", "value": cert_pem},
        "privateKey": {"@type": "Text", "secret": key_pem},
    }}}, "u1"]])
    print(f"[sync-tls] Zertifikat {match['id']} für {hostname} aktualisiert.")
else:
    jmap([["x:Certificate/set", {"create": {"c1": {
        "certificate": {"@type": "Text", "value": cert_pem},
        "privateKey": {"@type": "Text", "secret": key_pem},
    }}}, "c1"]])
    print(f"[sync-tls] Zertifikat für {hostname} neu importiert.")
PY

cd "$PROJECT_DIR"
docker compose restart stalwart >/dev/null
echo "[sync-tls] Stalwart mit aktuellem Zertifikat neu geladen."

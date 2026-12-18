#!/usr/bin/env bash
# Generiert sichere DKIM-Schlüsselpaare (RSA-2048 und Ed25519) für sitcode.de
# und gibt die zugehörigen DNS-TXT-Einträge aus.
# Hinweis: Stalwart verwaltet DKIM bei dkimManagement=Automatic auch vollautomatisch.
# Dieses Skript dient zur manuellen Schlüsselgenerierung oder für eigene Selektoren.
set -euo pipefail

DOMAIN="${1:-sitcode.de}"
SELECTOR="${2:-sitcode$(date +%Y%m)}"
OUT_DIR="${3:-./dkim-keys}"

mkdir -p "$OUT_DIR"
chmod 700 "$OUT_DIR"

RSA_PRIV="$OUT_DIR/${SELECTOR}-rsa.private.pem"
RSA_PUB="$OUT_DIR/${SELECTOR}-rsa.public.pem"
ED_PRIV="$OUT_DIR/${SELECTOR}-ed25519.private.pem"
ED_PUB="$OUT_DIR/${SELECTOR}-ed25519.public.pem"

echo "Generiere RSA-2048 DKIM-Schlüssel für ${DOMAIN} (Selektor: ${SELECTOR})..."
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$RSA_PRIV"
openssl pkey -in "$RSA_PRIV" -pubout -out "$RSA_PUB"
chmod 600 "$RSA_PRIV"

RSA_B64=$(grep -v '^-----' "$RSA_PUB" | tr -d '\n')

echo "Generiere Ed25519 DKIM-Schlüssel für ${DOMAIN} (Selektor: ${SELECTOR}ed)..."
openssl genpkey -algorithm ED25519 -out "$ED_PRIV"
openssl pkey -in "$ED_PRIV" -pubout -out "$ED_PUB"
chmod 600 "$ED_PRIV"

# Für DNS-DKIM benötigt Ed25519 den rohen 32-Byte Public Key (letzte 32 Bytes der DER-Struktur)
ED_B64=$(openssl pkey -in "$ED_PRIV" -pubout -outform DER | tail -c 32 | base64 -w0)

echo ""
echo "================================================================="
echo "DKIM-Schlüssel erfolgreich erzeugt in: $OUT_DIR"
echo "NIEMALS *.private.pem in Git einchecken oder weitergeben!"
echo "================================================================="
echo ""
echo "DNS TXT-Eintrag (RSA-2048):"
echo "  Name:  ${SELECTOR}._domainkey.${DOMAIN}"
echo "  Typ:   TXT"
echo "  Wert:  v=DKIM1; k=rsa; p=${RSA_B64}"
echo ""
echo "DNS TXT-Eintrag (Ed25519):"
echo "  Name:  ${SELECTOR}ed._domainkey.${DOMAIN}"
echo "  Typ:   TXT"
echo "  Wert:  v=DKIM1; k=ed25519; p=${ED_B64}"
echo ""

# DNS-Konfiguration für Sitcode Mail (`sitcode.de`)

Diese Einträge werden im **Strato Kundenlogin → Domains → sitcode.de → DNS** gesetzt.

> **WICHTIG:** Den bestehenden A-Record für die Website (`sitcode.de -> 194.164.194.48`) und den CNAME `www.sitcode.de -> sitcode.de` **NICHT verändern oder löschen**, damit `https://sitcode.de` jederzeit erreichbar bleibt!

## 1. Erforderliche DNS-Einträge

| Typ | Host / Name | Wert | Hinweis |
| --- | --- | --- | --- |
| **A** | `mail.sitcode.de` | `194.164.194.48` | **Wichtig:** Aktuell existiert ein CNAME `mail -> sitcode.de`. Diesen löschen und als echten **A-Record** anlegen (RFC 2181 verbietet CNAME als MX-Ziel). |
| **MX** | `@` (`sitcode.de`) | Priorität `10`, Ziel `mail.sitcode.de.` | Leitet eingehende E-Mails an deinen Server. |
| **TXT (SPF)** | `@` (`sitcode.de`) | `v=spf1 mx ip4:194.164.194.48 -all` | Erlaubt ausschließlich deinen Mailserver zum Versand für `sitcode.de`. |
| **TXT (DKIM)** | `<selektor>._domainkey.sitcode.de` | Aus dem Admin-Panel (`/admin` → Tab **DNS-Prüfung** → *Stalwart DNS-Zone*) kopieren | Stalwart generiert automatisch RSA-2048- und Ed25519-DKIM-Schlüssel. Alternativ manuell über `./stalwart/generate-dkim.sh`. |
| **TXT (DMARC)** | `_dmarc.sitcode.de` | `v=DMARC1; p=quarantine; rua=mailto:postmaster@sitcode.de; adkim=s; aspf=s` | Nach erfolgreichen Tests (1–2 Wochen) auf `p=reject` verschärfen. |
| **PTR (rDNS)** | `194.164.194.48` | `mail.sitcode.de` | Wird im **Strato ServerLogin** (IP-Verwaltung / Reverse DNS) gesetzt – essenziell für die Zustellung an Gmail, Outlook, GMX & Web.de! |

## 2. Optionale Einträge (empfohlen)

| Typ | Host / Name | Wert |
| --- | --- | --- |
| **TXT (MTA-STS)** | `_mta-sts.sitcode.de` | `v=STSv1; id=20261218` |
| **TXT (TLS-RPT)** | `_smtp._tls.sitcode.de` | `v=TLSRPTv1; rua=mailto:postmaster@sitcode.de` |

## 3. Port-25-Prüfung bei Strato

Manche V-Server-Tarife blockieren ausgehende Verbindungen auf TCP-Port 25 standardmäßig gegen Spam. Prüfe direkt auf dem VPS:

```bash
timeout 5 bash -c 'echo QUIT | nc -w 3 gmail-smtp-in.l.google.com 25'
```

Erscheint eine `220 mx.google.com ESMTP ...`-Antwort, ist Port 25 frei. Andernfalls im Strato-Support eine Freischaltung für Port 25 anfragen.

## 4. Live-Überprüfung

Nach dem Setzen der Einträge kannst du im Sitcode-Mail-Adminpanel unter **`/admin` → DNS-Prüfung** alle Einträge (A, MX, SPF, DMARC, PTR, MTA-STS, TLS-RPT) auf Knopfdruck live validieren.

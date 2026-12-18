# Testbericht – Sitcode Mail

## 1. Erfolgreich verifizierte Tests (lokal gegen echten Stalwart v1.3.1)

| Testbereich | Status | Verifiziertes Ergebnis |
| --- | --- | --- |
| **TypeScript / ESLint / Production Build** | Bestanden | `tsc --noEmit`, `eslint` und `next build` (Next.js `16.5.3` Standalone) ohne Fehler |
| **Kryptografie & Session-Sicherheit** | Bestanden | AES-256-GCM Roundtrip + Manipulationserkennung, Session-Ablauf, IP-Anonymisierung (`tests/security.test.ts`) |
| **2FA (TOTP RFC 6238)** | Bestanden | Secret-Generierung, `otpauth://`-URI, Code-Prüfung und Ablehnung falscher Codes |
| **Brute-Force Rate Limiting** | Bestanden | Sperre nach Limit-Überschreitung und Entsperrung nach Reset |
| **HTML-XSS-Sanitizing & Tracking-Blocker** | Bestanden | `<script>`, `onerror`, `javascript:` und unsichere SVG-Data-URIs entfernt; externe Bilder standardmäßig blockiert, bei Opt-in mit `referrerpolicy="no-referrer"` geladen |
| **SQLite-Persistenz** | Bestanden | Signaturen, verschlüsselte 2FA-Secrets, Weiterleitungen und Audit-Logs |
| **Authentifizierung & Zugriffsschutz (HTTP)** | Bestanden | `401` ohne Session auf `/api/mail/*` & `/api/admin/*`, `401` bei falschem Passwort, `403` bei fehlendem `x-csrf-token`, sauberer Logout |
| **Echter SMTP-Versand & IMAP-Empfang (IMAPS 993 + SMTP 587)** | Bestanden | Versand mit HTML & Anhang, bytegenauer Anhang-Download, Flags, eigener Ordner, Verschieben, Suche, Löschen (`tests/integration.test.ts`) |
| **Admin-Panel & Stalwart Management API** | Bestanden | Postfach anlegen, `maxDiskQuota`, Aliasse, Serverstatus, Deaktivierung (Login danach abgewiesen), Löschung |
| **Open-Relay-Schutz (Port 25)** | Bestanden | Unauthentifizierter Relay-Versuch an externe Adresse wird von Stalwart mit `5xx` abgelehnt |
| **Container-Neustart & Persistenz** | Bestanden | Gesendete/empfangene E-Mail überlebt `docker compose restart stalwart` vollständig |
| **Backup & Integritätsprüfung** | Bestanden | `deploy/backup.sh` sichert RocksDB-, SQLite-Volume & `.env` (chmod 600) inkl. verifizierter `SHA256SUMS` |

## 2. Noch offen (erfordert Live-VPS & DNS-Freigabe)

- **Vorabprüfung auf dem Strato-VPS (`194.164.194.48`):** Ressourcen, freie Ports, ausgehender TCP-Port 25 (`deploy/check-server.sh`).
- **DNS-Umstellung bei Strato:** Umwandlung von `mail.sitcode.de` von CNAME zu A-Record (`194.164.194.48`), Anlage von MX, SPF, DKIM (aus Stalwart), DMARC und PTR/rDNS.
- **Externer Zustelltest:** Echter E-Mail-Versand und -Empfang mit Gmail, Outlook, GMX/Web.de sowie externe SPF/DKIM/DMARC-Prüfung (z. B. mail-tester.com).
- **Caddy-Integration auf dem Live-Server:** Eintrag aus `deploy/Caddyfile.sitcode-mail` erst nach DNS-Umstellung aktivieren.
- **Desktop-/Mobile-Clients:** Verbindungstest mit Thunderbird, Apple Mail oder Outlook auf Port `993` (IMAPS) und `465`/`587` (SMTP).
- **Rechtstexte für Webmail:** Falls externe Benutzer (außerhalb des eigenen Betriebs) Postfächer erhalten sollen, Datenschutzerklärung für `mail.sitcode.de` ergänzen.

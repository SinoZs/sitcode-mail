# Sitcode Mail – Self-Hosted Mailserver & Webmail

Eigenständiger, produktionsreifer Mailserver mit moderner Webmail-Anwendung und geschütztem Administrationspanel für **sitcode.de** (`https://mail.sitcode.de`).

## Architektur

| Komponente | Technologie | Aufgabe |
| --- | --- | --- |
| **Mailserver** | Stalwart Mail Server (`v1.3.1`, Docker) | SMTP (25/465/587), IMAPS (993), DKIM, SPF, DMARC, Spamfilter, Warteschlange, persistenter RocksDB-Speicher |
| **Webmail & Admin** | Next.js 16 (TypeScript) + Tailwind CSS v4 | Vollständiger IMAP/SMTP-Client, Rich-Text-Editor, 2FA (TOTP), HTML-Sanitizing, Tracking-Blocker, Admin-Panel |
| **Reverse Proxy** | Bestehender Caddy auf dem Strato-VPS | HTTPS (Let's Encrypt) für `mail.sitcode.de` → `127.0.0.1:3100` ohne Konflikt mit `sitcode.de` (Port 3000) |
| **App-Speicher** | SQLite (WAL) im Docker-Volume | Signaturen, verschlüsselte 2FA-Secrets, Weiterleitungen, datenschutzfreundliches Audit-Log |

## Funktionen

- **Webmail:** Posteingang, Gesendet, Entwürfe, Spam, Papierkorb, Archiv, eigene Ordner, Live-Suche, Mehrfachauswahl, Favoriten, Lesen/Ungelesen, Verschieben/Löschen, Rich-Text-Composer (Antworten, Allen antworten, Weiterleiten, CC/BCC, Anhänge, Auto-Entwürfe, Signaturen), Dark- & Light-Mode.
- **Sicherheit:** Verschlüsselte HTTP-only Cookies (AES-256-GCM), CSRF-Schutz, Brute-Force-Rate-Limiting, optionale TOTP-2FA, HTML-XSS-Bereinigung, standardmäßige Blockierung externer Tracking-Bilder, Open-Relay-Schutz, keine öffentliche Registrierung.
- **Administration (`/admin`):** Postfächer anlegen/bearbeiten/deaktivieren/löschen, Quotas, Passwort-Reset, Aliasse, Weiterleitungen, Serverstatus, Speicherverbrauch, Warteschlange, Spam-Status, Live-DNS-Prüfung.

## Externe E-Mail-Clients (Thunderbird, Outlook, Apple Mail)

| Protokoll | Server | Port | Verschlüsselung | Benutzername |
| --- | --- | --- | --- | --- |
| **IMAP (Abruf)** | `mail.sitcode.de` | `993` | SSL/TLS | Vollständige E-Mail (z. B. `simonschanz@sitcode.de`) |
| **SMTP (Versand)** | `mail.sitcode.de` | `465` (oder `587`) | SSL/TLS (bzw. STARTTLS) | Vollständige E-Mail |

## Dokumentationen

- [Installationsanleitung & Rollback](docs/INSTALLATION.md)
- [DNS-Konfiguration bei Strato](docs/DNS-KONFIGURATION.md)
- [Backup & Wiederherstellung](docs/BACKUP-RESTORE.md)
- [Update-Anleitung](docs/UPDATE.md)
- [Testbericht & bekannte Einschränkungen](docs/TESTBERICHT.md)

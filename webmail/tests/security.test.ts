import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it, beforeAll } from "vitest";

const tmpDb = path.join(os.tmpdir(), `sitcode-mail-test-${Date.now()}.db`);
process.env.SESSION_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.APP_DB_PATH = tmpDb;

import { anonymizeIp, decryptString, encryptString } from "@/lib/crypto";
import {
  deleteForwardingRule,
  getUserSettings,
  listForwardingRules,
  listRecentAuditLogs,
  recordAuditLog,
  saveUserSignature,
  saveUserTotp,
  upsertForwardingRule,
} from "@/lib/db";
import { checkRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { htmlToPlainText, sanitizeEmailHtml, sanitizeOutgoingHtml } from "@/lib/sanitize";
import { createSessionPayload, decodeSessionCookie, encodeSessionCookie } from "@/lib/session";
import { buildOtpAuthUri, generateTotpCode, generateTotpSecret, verifyTotpCode } from "@/lib/totp";

describe("Kryptografie & Session-Sicherheit", () => {
  it("verschlüsselt und entschlüsselt Strings mit AES-256-GCM und erkennt Manipulationen", () => {
    const plain = "SehrGeheimesPasswort!2026";
    const enc = encryptString(plain);
    expect(enc).not.toContain(plain);
    expect(decryptString(enc)).toBe(plain);
    expect(decryptString(enc.slice(0, -4) + "AAAA")).toBeNull();
  });

  it("kodiert Session-Cookies sicher und lehnt abgelaufene Sessions ab", () => {
    const session = createSessionPayload({
      email: "simonschanz@sitcode.de",
      password: "Password123!",
      displayName: "Simon Schanz",
      role: "admin",
    });
    const token = encodeSessionCookie(session);
    const decoded = decodeSessionCookie(token);
    expect(decoded?.email).toBe("simonschanz@sitcode.de");
    expect(decoded?.role).toBe("admin");

    const expired = encodeSessionCookie({ ...session, expiresAt: Date.now() - 1000 });
    expect(decodeSessionCookie(expired)).toBeNull();
  });

  it("anonymisiert IP-Adressen für datenschutzfreundliches Logging", () => {
    const hash = anonymizeIp("194.164.194.48");
    expect(hash).toHaveLength(12);
    expect(hash).not.toContain("194");
  });
});

describe("Zwei-Faktor-Authentifizierung (TOTP)", () => {
  it("erzeugt gültige RFC-6238-Codes und lehnt falsche Codes ab", () => {
    const secret = generateTotpSecret();
    const uri = buildOtpAuthUri("simonschanz@sitcode.de", secret);
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain(secret);

    const now = Date.now();
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, 1, now)).toBe(true);
    expect(verifyTotpCode(secret, "000000", 1, now)).toBe(code === "000000");
    expect(verifyTotpCode(secret, "abcdef", 1, now)).toBe(false);
  });
});

describe("Rate Limiting (Brute-Force-Schutz)", () => {
  it("blockiert nach Überschreiten der maximalen Versuche und entsperrt nach Reset", () => {
    const key = `test-limit-${Date.now()}`;
    expect(checkRateLimit(key, 3, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 3, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 3, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    resetRateLimit(key);
    expect(checkRateLimit(key, 3, 60_000).allowed).toBe(true);
  });
});

describe("HTML-Sanitizing & Tracking-Bilder-Blocker", () => {
  it("entfernt XSS-Payloads und blockiert externe Tracking-Bilder standardmäßig", () => {
    const malicious = `
      <p>Hallo!</p>
      <script>alert('xss')</script>
      <a href="javascript:alert(1)">Klick</a>
      <img src="https://tracker.evil.example/pixel.gif" alt="Pixel" onerror="alert(2)" />
      <img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" />
    `;
    const blocked = sanitizeEmailHtml(malicious, { allowExternalImages: false });
    expect(blocked.html).not.toContain("<script");
    expect(blocked.html).not.toContain("javascript:");
    expect(blocked.html).not.toContain("onerror");
    expect(blocked.html).not.toContain("<img");
    expect(blocked.blockedExternalImages).toBe(1);
    expect(blocked.html).toContain("Externes Bild blockiert");

    const allowed = sanitizeEmailHtml(malicious, { allowExternalImages: true });
    expect(allowed.blockedExternalImages).toBe(0);
    expect(allowed.html).toContain('referrerpolicy="no-referrer"');
    expect(allowed.html).not.toContain("<script");
  });

  it("bereinigt ausgehendes Rich-Text-HTML", () => {
    const clean = sanitizeOutgoingHtml("<b>Hallo</b><script>bad()</script><a href='https://sitcode.de'>Link</a>");
    expect(clean).toContain("<b>Hallo</b>");
    expect(clean).not.toContain("<script");
    expect(clean).toContain('rel="noopener noreferrer"');
  });

  it("behält Start- und Listenwerte bei nummerierten Listen im HTML-Filter", () => {
    const incoming = sanitizeEmailHtml('<ol start="3"><li>Drei</li><li value="7">Sieben</li></ol>');
    expect(incoming.html).toContain('start="3"');
    expect(incoming.html).toContain('value="7"');

    const outgoing = sanitizeOutgoingHtml('<ol start="4"><li>Vier</li></ol>');
    expect(outgoing).toContain('start="4"');
  });

  it("übernimmt Aufzählungen und nummerierte Listen sauber in Reintext", () => {
    const ordered = htmlToPlainText('<p>Aufgaben:</p><ol><li>Erster Punkt</li><li>Zweiter Punkt</li></ol>');
    expect(ordered).toContain("1. Erster Punkt\n2. Zweiter Punkt");

    const continued = htmlToPlainText('<ol start="3"><li>Drei</li><li value="7">Sieben</li><li>Acht</li></ol>');
    expect(continued).toBe("3. Drei\n7. Sieben\n8. Acht");

    const nested = htmlToPlainText("<ul><li>A<ul><li>A1</li><li>A2</li></ul></li><li>B</li></ul>");
    expect(nested).toBe("- A\n  - A1\n  - A2\n- B");

    const reversed = htmlToPlainText("<ol reversed><li>Drei</li><li>Zwei</li><li>Eins</li></ol>");
    expect(reversed).toBe("3. Drei\n2. Zwei\n1. Eins");

    const trailingAfterSublist = htmlToPlainText("<ul><li>Parent<ul><li>Child</li></ul>Nachsatz</li><li>Weiter</li></ul>");
    expect(trailingAfterSublist).toBe("- Parent\n  - Child\nNachsatz\n- Weiter");
  });
});

describe("App-Datenbank (SQLite)", () => {
  beforeAll(() => {
    // DB wird beim ersten Zugriff unter tmpDb initialisiert
  });

  it("speichert Signaturen, verschlüsselte 2FA-Secrets, Weiterleitungen und Audit-Logs", () => {
    saveUserSignature("simonschanz@sitcode.de", "<b>Simon</b>", "Simon");
    saveUserTotp("simonschanz@sitcode.de", "JBSWY3DPEHPK3PXP", true);
    const settings = getUserSettings("simonschanz@sitcode.de");
    expect(settings.signatureHtml).toBe("<b>Simon</b>");
    expect(settings.totpEnabled).toBe(true);
    expect(settings.totpSecret).toBe("JBSWY3DPEHPK3PXP");

    upsertForwardingRule("info@sitcode.de", ["simonschanz@sitcode.de"], true, "grp-1");
    const rules = listForwardingRules();
    expect(rules.length).toBeGreaterThanOrEqual(1);
    const infoRule = rules.find((r) => r.sourceEmail === "info@sitcode.de");
    expect(infoRule?.targetEmails).toEqual(["simonschanz@sitcode.de"]);
    if (infoRule) deleteForwardingRule(infoRule.id);

    recordAuditLog({ actorEmail: "simonschanz@sitcode.de", action: "test_event" });
    expect(listRecentAuditLogs(5)[0]?.action).toBe("test_event");

    try {
      fs.unlinkSync(tmpDb);
    } catch {
      // ignore
    }
  });
});

describe("IMAP Ordner-Deduplizierung", () => {
  it("entfernt leere doppelte Standard-Ordner (Sent/Junk/Trash) neben Stalwart Special-Use-Ordnern", async () => {
    const { deduplicateFolders } = await import("../src/lib/imap");
    const { folders, emptyDuplicatePaths } = deduplicateFolders([
      { path: "INBOX", name: "INBOX", specialUse: "\\Inbox", hasNativeSpecialUse: true, total: 5, unseen: 2 },
      { path: "Sent Items", name: "Sent Items", specialUse: "\\Sent", hasNativeSpecialUse: true, total: 1, unseen: 0 },
      { path: "Sent", name: "Sent", specialUse: "\\Sent", hasNativeSpecialUse: false, total: 0, unseen: 0 },
      { path: "Junk Mail", name: "Junk Mail", specialUse: "\\Junk", hasNativeSpecialUse: true, total: 0, unseen: 0 },
      { path: "Junk", name: "Junk", specialUse: "\\Junk", hasNativeSpecialUse: false, total: 0, unseen: 0 },
      { path: "Deleted Items", name: "Deleted Items", specialUse: "\\Trash", hasNativeSpecialUse: true, total: 0, unseen: 0 },
      { path: "Trash", name: "Trash", specialUse: "\\Trash", hasNativeSpecialUse: false, total: 0, unseen: 0 },
    ]);

    expect(folders.filter((f) => f.specialUse === "\\Sent")).toHaveLength(1);
    expect(folders.filter((f) => f.specialUse === "\\Junk")).toHaveLength(1);
    expect(folders.filter((f) => f.specialUse === "\\Trash")).toHaveLength(1);
    expect(folders.find((f) => f.specialUse === "\\Sent")?.path).toBe("Sent Items");
    expect(emptyDuplicatePaths).toEqual(["Sent", "Junk", "Trash"]);
  });

  it("behält nicht-leere Zweit-Ordner ohne Datenverlust unter ihrem echten Namen", async () => {
    const { deduplicateFolders } = await import("../src/lib/imap");
    const { folders, emptyDuplicatePaths } = deduplicateFolders([
      { path: "Sent Items", name: "Sent Items", specialUse: "\\Sent", hasNativeSpecialUse: true, total: 3, unseen: 0 },
      { path: "Sent", name: "Sent", specialUse: "\\Sent", hasNativeSpecialUse: false, total: 2, unseen: 0 },
    ]);

    expect(emptyDuplicatePaths).toEqual([]);
    expect(folders).toHaveLength(2);
    expect(folders.filter((f) => f.specialUse === "\\Sent")).toHaveLength(1);
    expect(folders.find((f) => f.path === "Sent")?.specialUse).toBeNull();
  });
});

describe("Stalwart Sieve-Weiterleitung", () => {
  it("erzeugt ein gültiges Sieve-Skript ohne Weiterleitungsschleife auf die Quelladresse", async () => {
    const { buildForwardingSieveScript } = await import("../src/lib/stalwart");
    const script = buildForwardingSieveScript("kontakt@sitcode.de", [
      "simonschanz@sitcode.de",
      "kontakt@sitcode.de",
      "SIMONSCHANZ@sitcode.de",
    ]);
    expect(script).toContain('redirect "simonschanz@sitcode.de";');
    expect(script).not.toContain('redirect "kontakt@sitcode.de";');
    expect(script).toContain("keep;");
  });
});

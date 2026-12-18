import crypto from "crypto";

function boolEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  return raw === "true" || raw === "1";
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

let ephemeralFallbackSecret: string | null = null;

export function getSessionSecret(): Buffer {
  const raw = process.env.SESSION_SECRET?.trim();
  if (raw && raw.length >= 32) {
    return crypto.createHash("sha256").update(raw).digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET muss im Produktivbetrieb mindestens 32 Zeichen lang sein.");
  }
  if (!ephemeralFallbackSecret) {
    ephemeralFallbackSecret = crypto.randomBytes(32).toString("hex");
  }
  return crypto.createHash("sha256").update(ephemeralFallbackSecret).digest();
}

export function getEnv() {
  return {
    mailDomain: process.env.MAIL_DOMAIN || "sitcode.de",
    mailHostname: process.env.MAIL_HOSTNAME || "mail.sitcode.de",
    webmailUrl: process.env.WEBMAIL_URL || "https://mail.sitcode.de",
    serverPublicIp: process.env.SERVER_PUBLIC_IP || "194.164.194.48",
    stalwartUrl: (process.env.STALWART_URL || "http://stalwart:8080").replace(/\/$/, ""),
    stalwartAdminUser: process.env.STALWART_ADMIN_USER || "",
    stalwartAdminPassword: process.env.STALWART_ADMIN_PASSWORD || "",
    imapHost: process.env.IMAP_HOST || "stalwart",
    imapPort: intEnv("IMAP_PORT", 143),
    imapSecure: boolEnv("IMAP_SECURE", false),
    imapTlsRejectUnauthorized: boolEnv("IMAP_TLS_REJECT_UNAUTHORIZED", false),
    smtpHost: process.env.SMTP_HOST || "stalwart",
    smtpPort: intEnv("SMTP_PORT", 587),
    smtpSecure: boolEnv("SMTP_SECURE", false),
    smtpTlsRejectUnauthorized: boolEnv("SMTP_TLS_REJECT_UNAUTHORIZED", false),
    cookieSecure: boolEnv("COOKIE_SECURE", process.env.NODE_ENV === "production"),
    appDbPath: process.env.APP_DB_PATH || "./data/sitcode-mail.db",
    maxAttachmentBytes: intEnv("MAX_ATTACHMENT_SIZE_MB", 25) * 1024 * 1024,
    sessionTtlMs: intEnv("SESSION_TTL_HOURS", 12) * 60 * 60 * 1000,
    rateLimitLoginMax: intEnv("RATE_LIMIT_LOGIN_MAX", 8),
    rateLimitLoginWindowMs: intEnv("RATE_LIMIT_LOGIN_WINDOW_MIN", 15) * 60 * 1000,
  };
}

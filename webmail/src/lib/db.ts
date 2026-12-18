import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { getEnv } from "./env";
import { decryptString, encryptString } from "./crypto";

let dbInstance: Database.Database | null = null;

function initSchema(db: Database.Database) {
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_settings (
      email TEXT PRIMARY KEY,
      signature_html TEXT NOT NULL DEFAULT '',
      signature_text TEXT NOT NULL DEFAULT '',
      totp_secret_enc TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS forwarding_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_email TEXT NOT NULL UNIQUE,
      target_emails TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      stalwart_group_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT,
      ip_hash TEXT,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;
  const dbPath = getEnv().appDbPath;
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const db = new Database(dbPath);
  initSchema(db);
  dbInstance = db;
  return db;
}

export type UserSettingsRecord = {
  email: string;
  signatureHtml: string;
  signatureText: string;
  totpEnabled: boolean;
  totpSecret: string | null;
};

export function getUserSettings(email: string): UserSettingsRecord {
  const db = getDb();
  const normalized = email.toLowerCase();
  const row = db
    .prepare(
      "SELECT email, signature_html, signature_text, totp_secret_enc, totp_enabled FROM user_settings WHERE email = ?",
    )
    .get(normalized) as
    | {
        email: string;
        signature_html: string;
        signature_text: string;
        totp_secret_enc: string | null;
        totp_enabled: number;
      }
    | undefined;

  if (!row) {
    return {
      email: normalized,
      signatureHtml: "",
      signatureText: "",
      totpEnabled: false,
      totpSecret: null,
    };
  }

  return {
    email: row.email,
    signatureHtml: row.signature_html,
    signatureText: row.signature_text,
    totpEnabled: row.totp_enabled === 1,
    totpSecret: row.totp_secret_enc ? decryptString(row.totp_secret_enc) : null,
  };
}

export function saveUserSignature(email: string, signatureHtml: string, signatureText: string) {
  const db = getDb();
  const normalized = email.toLowerCase();
  db.prepare(
    `INSERT INTO user_settings (email, signature_html, signature_text, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(email) DO UPDATE SET
       signature_html = excluded.signature_html,
       signature_text = excluded.signature_text,
       updated_at = datetime('now')`,
  ).run(normalized, signatureHtml, signatureText);
}

export function saveUserTotp(email: string, secret: string | null, enabled: boolean) {
  const db = getDb();
  const normalized = email.toLowerCase();
  const enc = secret ? encryptString(secret) : null;
  db.prepare(
    `INSERT INTO user_settings (email, totp_secret_enc, totp_enabled, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(email) DO UPDATE SET
       totp_secret_enc = excluded.totp_secret_enc,
       totp_enabled = excluded.totp_enabled,
       updated_at = datetime('now')`,
  ).run(normalized, enc, enabled ? 1 : 0);
}

export function recordAuditLog(params: {
  actorEmail: string;
  action: string;
  target?: string;
  ipHash?: string;
  details?: string;
}) {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_logs (actor_email, action, target, ip_hash, details)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    params.actorEmail.toLowerCase(),
    params.action,
    params.target ?? null,
    params.ipHash ?? null,
    params.details ?? null,
  );
}

export function listRecentAuditLogs(limit = 50) {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, actor_email as actorEmail, action, target, ip_hash as ipHash, details, created_at as createdAt
       FROM audit_logs ORDER BY id DESC LIMIT ?`,
    )
    .all(limit) as Array<{
    id: number;
    actorEmail: string;
    action: string;
    target: string | null;
    ipHash: string | null;
    details: string | null;
    createdAt: string;
  }>;
}

export type ForwardingRuleRow = {
  id: number;
  sourceEmail: string;
  targetEmails: string[];
  enabled: boolean;
  stalwartGroupId: string | null;
  updatedAt: string;
};

export function listForwardingRules(): ForwardingRuleRow[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, source_email, target_emails, enabled, stalwart_group_id, updated_at
       FROM forwarding_rules ORDER BY source_email ASC`,
    )
    .all() as Array<{
    id: number;
    source_email: string;
    target_emails: string;
    enabled: number;
    stalwart_group_id: string | null;
    updated_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    sourceEmail: r.source_email,
    targetEmails: JSON.parse(r.target_emails) as string[],
    enabled: r.enabled === 1,
    stalwartGroupId: r.stalwart_group_id,
    updatedAt: r.updated_at,
  }));
}

export function upsertForwardingRule(
  sourceEmail: string,
  targetEmails: string[],
  enabled: boolean,
  stalwartGroupId: string | null,
) {
  const db = getDb();
  db.prepare(
    `INSERT INTO forwarding_rules (source_email, target_emails, enabled, stalwart_group_id, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(source_email) DO UPDATE SET
       target_emails = excluded.target_emails,
       enabled = excluded.enabled,
       stalwart_group_id = excluded.stalwart_group_id,
       updated_at = datetime('now')`,
  ).run(sourceEmail.toLowerCase(), JSON.stringify(targetEmails), enabled ? 1 : 0, stalwartGroupId);
}

export function deleteForwardingRule(id: number): ForwardingRuleRow | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, source_email, target_emails, enabled, stalwart_group_id, updated_at
       FROM forwarding_rules WHERE id = ?`,
    )
    .get(id) as
    | {
        id: number;
        source_email: string;
        target_emails: string;
        enabled: number;
        stalwart_group_id: string | null;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;
  db.prepare("DELETE FROM forwarding_rules WHERE id = ?").run(id);
  return {
    id: row.id,
    sourceEmail: row.source_email,
    targetEmails: JSON.parse(row.target_emails) as string[],
    enabled: row.enabled === 1,
    stalwartGroupId: row.stalwart_group_id,
    updatedAt: row.updated_at,
  };
}

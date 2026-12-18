import { ImapFlow, type MailboxObject } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import { getEnv } from "./env";
import { sanitizeEmailHtml } from "./sanitize";

export type MailCredentials = {
  email: string;
  password: string;
};

export type FolderInfo = {
  path: string;
  name: string;
  specialUse: string | null;
  total: number;
  unseen: number;
};

export type MailAddress = {
  name: string;
  address: string;
};

export type MessageSummary = {
  uid: number;
  messageId: string;
  subject: string;
  from: MailAddress[];
  to: MailAddress[];
  date: string;
  size: number;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  hasAttachments: boolean;
};

export type AttachmentMeta = {
  index: number;
  filename: string;
  contentType: string;
  size: number;
  contentId?: string;
};

export type MessageDetail = {
  uid: number;
  folder: string;
  messageId: string;
  inReplyTo: string | null;
  references: string[];
  subject: string;
  from: MailAddress[];
  to: MailAddress[];
  cc: MailAddress[];
  replyTo: MailAddress[];
  date: string;
  seen: boolean;
  flagged: boolean;
  html: string | null;
  text: string | null;
  blockedExternalImages: number;
  attachments: AttachmentMeta[];
};

const STANDARD_FOLDERS = ["Sent", "Drafts", "Junk", "Trash", "Archive"];

function createImapClient(creds: MailCredentials): ImapFlow {
  const env = getEnv();
  return new ImapFlow({
    host: env.imapHost,
    port: env.imapPort,
    secure: env.imapSecure,
    auth: {
      user: creds.email,
      pass: creds.password,
    },
    tls: {
      rejectUnauthorized: env.imapTlsRejectUnauthorized,
    },
    logger: false,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  });
}

async function withImap<T>(creds: MailCredentials, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = createImapClient(creds);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

export async function verifyImapCredentials(email: string, password: string): Promise<boolean> {
  const client = createImapClient({ email, password });
  try {
    await client.connect();
    await client.logout();
    return true;
  } catch {
    try {
      client.close();
    } catch {
      // ignore
    }
    return false;
  }
}

function mapAddresses(list?: Array<{ name?: string; address?: string }>): MailAddress[] {
  if (!list) return [];
  return list
    .filter((item) => Boolean(item.address))
    .map((item) => ({
      name: item.name || "",
      address: item.address || "",
    }));
}

function mapParsedAddress(obj?: AddressObject | AddressObject[]): MailAddress[] {
  if (!obj) return [];
  const arr = Array.isArray(obj) ? obj : [obj];
  const result: MailAddress[] = [];
  for (const entry of arr) {
    for (const v of entry.value || []) {
      if (v.address) {
        result.push({ name: v.name || "", address: v.address });
      }
    }
  }
  return result;
}

function detectSpecialUse(path: string, specialUse?: string): string | null {
  if (specialUse) return specialUse;
  const lower = path.toLowerCase();
  if (lower === "inbox") return "\\Inbox";
  if (lower === "sent" || lower === "sent items" || lower === "gesendet") return "\\Sent";
  if (lower === "drafts" || lower === "entwürfe") return "\\Drafts";
  if (lower === "junk" || lower === "spam") return "\\Junk";
  if (lower === "trash" || lower === "deleted items" || lower === "papierkorb") return "\\Trash";
  if (lower === "archive" || lower === "archiv") return "\\Archive";
  return null;
}

export async function listFolders(creds: MailCredentials): Promise<FolderInfo[]> {
  return withImap(creds, async (client) => {
    let boxes = await client.list();
    const existingLower = new Set(boxes.map((b) => b.path.toLowerCase()));

    // Standard-Ordner automatisch anlegen, falls noch nicht vorhanden
    let createdAny = false;
    for (const folder of STANDARD_FOLDERS) {
      if (!existingLower.has(folder.toLowerCase())) {
        try {
          await client.mailboxCreate(folder);
          createdAny = true;
        } catch {
          // Ordner existiert evtl. unter anderem Case oder Special-Use
        }
      }
    }
    if (createdAny) {
      boxes = await client.list();
    }

    const result: FolderInfo[] = [];
    for (const box of boxes) {
      let total = 0;
      let unseen = 0;
      try {
        const status = await client.status(box.path, { messages: true, unseen: true });
        total = status.messages ?? 0;
        unseen = status.unseen ?? 0;
      } catch {
        // Non-selectable folder
      }
      result.push({
        path: box.path,
        name: box.name,
        specialUse: detectSpecialUse(box.path, box.specialUse),
        total,
        unseen,
      });
    }

    const order: Record<string, number> = {
      "\\Inbox": 0,
      "\\Drafts": 1,
      "\\Sent": 2,
      "\\Archive": 3,
      "\\Junk": 4,
      "\\Trash": 5,
    };

    result.sort((a, b) => {
      const oa = a.specialUse && a.specialUse in order ? order[a.specialUse] : 99;
      const ob = b.specialUse && b.specialUse in order ? order[b.specialUse] : 99;
      if (oa !== ob) return oa - ob;
      return a.path.localeCompare(b.path, "de");
    });

    return result;
  });
}

export async function createFolder(creds: MailCredentials, folderName: string): Promise<void> {
  const sanitized = folderName.trim();
  if (!sanitized || sanitized.length > 64 || /[\\/*?<>|]/.test(sanitized)) {
    throw new Error("Ungültiger Ordnername.");
  }
  await withImap(creds, async (client) => {
    await client.mailboxCreate(sanitized);
  });
}

export async function deleteFolder(creds: MailCredentials, folderPath: string): Promise<void> {
  const protectedLower = new Set(["inbox", "sent", "drafts", "junk", "trash", "archive"]);
  if (protectedLower.has(folderPath.toLowerCase())) {
    throw new Error("Standardordner können nicht gelöscht werden.");
  }
  await withImap(creds, async (client) => {
    await client.mailboxDelete(folderPath);
  });
}

function hasAttachmentsInStructure(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const n = node as {
    disposition?: string;
    dispositionParameters?: { filename?: string };
    parameters?: { name?: string };
    childNodes?: unknown[];
  };
  if (
    n.disposition?.toLowerCase() === "attachment" ||
    Boolean(n.dispositionParameters?.filename) ||
    Boolean(n.parameters?.name)
  ) {
    return true;
  }
  if (Array.isArray(n.childNodes)) {
    return n.childNodes.some((child) => hasAttachmentsInStructure(child));
  }
  return false;
}

export async function listMessages(
  creds: MailCredentials,
  folder: string,
  options: { search?: string; page?: number; pageSize?: number } = {},
): Promise<{ messages: MessageSummary[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 50));
  const query = options.search?.trim() || "";

  return withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      const mailbox = client.mailbox as MailboxObject | false;
      if (!mailbox || mailbox.exists === 0) {
        return { messages: [], total: 0, page, pageSize };
      }

      let uids: number[] = [];
      if (query) {
        const found = await client.search(
          {
            or: [{ subject: query }, { from: query }, { to: query }, { body: query }],
          },
          { uid: true },
        );
        uids = Array.isArray(found) ? found : [];
      } else {
        const found = await client.search({ all: true }, { uid: true });
        uids = Array.isArray(found) ? found : [];
      }

      // Neueste zuerst (höchste UID)
      uids.sort((a, b) => b - a);
      const total = uids.length;
      const start = (page - 1) * pageSize;
      const slice = uids.slice(start, start + pageSize);
      if (slice.length === 0) {
        return { messages: [], total, page, pageSize };
      }

      const range = slice.join(",");
      const fetched: MessageSummary[] = [];
      for await (const msg of client.fetch(
        range,
        {
          uid: true,
          flags: true,
          envelope: true,
          size: true,
          bodyStructure: true,
          internalDate: true,
        },
        { uid: true },
      )) {
        const flags = msg.flags ?? new Set<string>();
        const env = msg.envelope;
        const dateVal = env?.date || msg.internalDate || new Date();
        fetched.push({
          uid: msg.uid,
          messageId: env?.messageId || "",
          subject: env?.subject || "(Kein Betreff)",
          from: mapAddresses(env?.from),
          to: mapAddresses(env?.to),
          date:
            dateVal instanceof Date ? dateVal.toISOString() : new Date(String(dateVal)).toISOString(),
          size: msg.size ?? 0,
          seen: flags.has("\\Seen"),
          flagged: flags.has("\\Flagged"),
          answered: flags.has("\\Answered"),
          hasAttachments: hasAttachmentsInStructure(msg.bodyStructure),
        });
      }

      fetched.sort((a, b) => b.uid - a.uid);
      return { messages: fetched, total, page, pageSize };
    } finally {
      lock.release();
    }
  });
}

export async function getMessage(
  creds: MailCredentials,
  folder: string,
  uid: number,
  options: { allowExternalImages?: boolean; markSeen?: boolean } = {},
): Promise<MessageDetail | null> {
  return withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      const msg = await client.fetchOne(
        String(uid),
        { uid: true, flags: true, source: true, internalDate: true },
        { uid: true },
      );
      if (!msg || !msg.source) return null;

      if (options.markSeen !== false && !msg.flags?.has("\\Seen")) {
        await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      }

      const parsed = await simpleParser(msg.source);

      let cleanHtml: string | null = null;
      let blockedExternalImages = 0;

      if (parsed.html) {
        const sanitized = sanitizeEmailHtml(parsed.html, {
          allowExternalImages: options.allowExternalImages,
        });
        cleanHtml = sanitized.html;
        blockedExternalImages = sanitized.blockedExternalImages;
      }

      const attachments: AttachmentMeta[] = (parsed.attachments || []).map((att, index) => ({
        index,
        filename: att.filename || `anhang-${index + 1}`,
        contentType: att.contentType || "application/octet-stream",
        size: att.size || att.content?.length || 0,
        contentId: att.contentId,
      }));

      const refs = Array.isArray(parsed.references)
        ? parsed.references
        : parsed.references
          ? [parsed.references]
          : [];

      const dateVal = parsed.date || msg.internalDate || new Date();

      return {
        uid: msg.uid,
        folder,
        messageId: parsed.messageId || "",
        inReplyTo: parsed.inReplyTo || null,
        references: refs,
        subject: parsed.subject || "(Kein Betreff)",
        from: mapParsedAddress(parsed.from),
        to: mapParsedAddress(parsed.to),
        cc: mapParsedAddress(parsed.cc),
        replyTo: mapParsedAddress(parsed.replyTo),
        date:
          dateVal instanceof Date ? dateVal.toISOString() : new Date(String(dateVal)).toISOString(),
        seen: true,
        flagged: msg.flags?.has("\\Flagged") ?? false,
        html: cleanHtml,
        text: parsed.text || null,
        blockedExternalImages,
        attachments,
      };
    } finally {
      lock.release();
    }
  });
}

export async function downloadAttachment(
  creds: MailCredentials,
  folder: string,
  uid: number,
  attachmentIndex: number,
): Promise<{ filename: string; contentType: string; content: Buffer } | null> {
  return withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      const msg = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
      if (!msg || !msg.source) return null;
      const parsed = await simpleParser(msg.source);
      const att = parsed.attachments?.[attachmentIndex];
      if (!att) return null;
      return {
        filename: att.filename || `anhang-${attachmentIndex + 1}`,
        contentType: att.contentType || "application/octet-stream",
        content: att.content,
      };
    } finally {
      lock.release();
    }
  });
}

export async function updateMessageFlags(
  creds: MailCredentials,
  folder: string,
  uids: number[],
  changes: { seen?: boolean; flagged?: boolean },
): Promise<void> {
  if (uids.length === 0) return;
  const range = uids.join(",");
  await withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      if (changes.seen === true) {
        await client.messageFlagsAdd(range, ["\\Seen"], { uid: true });
      } else if (changes.seen === false) {
        await client.messageFlagsRemove(range, ["\\Seen"], { uid: true });
      }
      if (changes.flagged === true) {
        await client.messageFlagsAdd(range, ["\\Flagged"], { uid: true });
      } else if (changes.flagged === false) {
        await client.messageFlagsRemove(range, ["\\Flagged"], { uid: true });
      }
    } finally {
      lock.release();
    }
  });
}

export async function moveMessages(
  creds: MailCredentials,
  fromFolder: string,
  toFolder: string,
  uids: number[],
): Promise<void> {
  if (uids.length === 0 || fromFolder === toFolder) return;
  const range = uids.join(",");
  await withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(fromFolder);
    try {
      await client.messageMove(range, toFolder, { uid: true });
    } finally {
      lock.release();
    }
  });
}

export async function deleteMessages(
  creds: MailCredentials,
  folder: string,
  uids: number[],
  permanent = false,
): Promise<void> {
  if (uids.length === 0) return;
  const range = uids.join(",");
  const isTrash = folder.toLowerCase() === "trash" || folder.toLowerCase() === "papierkorb";

  await withImap(creds, async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      if (permanent || isTrash) {
        await client.messageDelete(range, { uid: true });
      } else {
        try {
          await client.messageMove(range, "Trash", { uid: true });
        } catch {
          await client.mailboxCreate("Trash");
          await client.messageMove(range, "Trash", { uid: true });
        }
      }
    } finally {
      lock.release();
    }
  });
}

export async function appendRawMessage(
  creds: MailCredentials,
  folder: string,
  rawMime: Buffer | string,
  flags: string[] = ["\\Seen"],
): Promise<number | null> {
  return withImap(creds, async (client) => {
    try {
      const res = await client.append(folder, rawMime, flags);
      return res && typeof res === "object" && "uid" in res && typeof res.uid === "number"
        ? res.uid
        : null;
    } catch {
      await client.mailboxCreate(folder);
      const res = await client.append(folder, rawMime, flags);
      return res && typeof res === "object" && "uid" in res && typeof res.uid === "number"
        ? res.uid
        : null;
    }
  });
}

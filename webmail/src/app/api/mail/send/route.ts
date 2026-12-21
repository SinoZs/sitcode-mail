import { NextResponse } from "next/server";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { deleteMessages, findSpecialUseFolder } from "@/lib/imap";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireAuthenticatedRequest } from "@/lib/session";
import { sendMail, type OutgoingAttachment } from "@/lib/smtp";

const emailAddressSchema = z.string().trim().email();

function parseEmailList(raw: string | null): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;
  const { session } = auth;

  // Versand-Rate-Limit pro Postfach (Missbrauchsschutz: max 60 Mails / 10 Min)
  const sendLimit = checkRateLimit(`send:${session.email}`, 60, 10 * 60 * 1000, true);
  if (!sendLimit.allowed) {
    return NextResponse.json(
      { error: `Versandlimit erreicht. Bitte warte ${sendLimit.retryAfterSec} Sekunden.` },
      { status: 429 },
    );
  }

  const env = getEnv();
  const contentType = request.headers.get("content-type") || "";

  let to: string[] = [];
  let cc: string[] = [];
  let bcc: string[] = [];
  let subject = "";
  let html = "";
  let text = "";
  let inReplyTo: string | undefined;
  let references: string[] | undefined;
  let draftUid: number | null = null;
  const attachments: OutgoingAttachment[] = [];

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    to = parseEmailList(String(form.get("to") || ""));
    cc = parseEmailList(String(form.get("cc") || ""));
    bcc = parseEmailList(String(form.get("bcc") || ""));
    subject = String(form.get("subject") || "").slice(0, 500);
    html = String(form.get("html") || "");
    text = String(form.get("text") || "");
    inReplyTo = form.get("inReplyTo") ? String(form.get("inReplyTo")) : undefined;
    const refsRaw = form.get("references") ? String(form.get("references")) : "";
    references = refsRaw ? refsRaw.split(/\s+/).filter(Boolean) : undefined;
    const draftRaw = form.get("draftUid") ? Number.parseInt(String(form.get("draftUid")), 10) : NaN;
    if (Number.isFinite(draftRaw) && draftRaw > 0) draftUid = draftRaw;

    let totalBytes = 0;
    const files = form.getAll("attachments");
    for (const file of files) {
      if (file instanceof File && file.size > 0) {
        totalBytes += file.size;
        if (totalBytes > env.maxAttachmentBytes) {
          return NextResponse.json(
            {
              error: `Anhänge überschreiten das Limit von ${Math.round(env.maxAttachmentBytes / 1024 / 1024)} MB.`,
            },
            { status: 413 },
          );
        }
        const arrayBuf = await file.arrayBuffer();
        attachments.push({
          filename: file.name || "anhang",
          contentType: file.type || "application/octet-stream",
          content: Buffer.from(arrayBuf),
        });
      }
    }
  } else {
    const json = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!json) {
      return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
    }
    to = Array.isArray(json.to) ? json.to.map(String) : parseEmailList(String(json.to || ""));
    cc = Array.isArray(json.cc) ? json.cc.map(String) : parseEmailList(String(json.cc || ""));
    bcc = Array.isArray(json.bcc) ? json.bcc.map(String) : parseEmailList(String(json.bcc || ""));
    subject = String(json.subject || "").slice(0, 500);
    html = String(json.html || "");
    text = String(json.text || "");
    inReplyTo = json.inReplyTo ? String(json.inReplyTo) : undefined;
    references = Array.isArray(json.references) ? json.references.map(String) : undefined;
    if (typeof json.draftUid === "number" && json.draftUid > 0) draftUid = json.draftUid;
  }

  if (to.length === 0) {
    return NextResponse.json(
      { error: "Bitte mindestens einen gültigen Empfänger angeben." },
      { status: 400 },
    );
  }

  for (const addr of [...to, ...cc, ...bcc]) {
    if (!emailAddressSchema.safeParse(addr).success) {
      return NextResponse.json(
        { error: `Ungültige E-Mail-Adresse: ${addr}` },
        { status: 400 },
      );
    }
  }

  try {
    const result = await sendMail(session, {
      to,
      cc,
      bcc,
      subject,
      html,
      text,
      inReplyTo,
      references,
      attachments,
      displayName: session.displayName,
    });

    // Falls aus einem Entwurf gesendet wurde, alten Entwurf entfernen
    if (draftUid) {
      const draftsFolder = await findSpecialUseFolder(session, "\\Drafts", "Drafts");
      await deleteMessages(session, draftsFolder, [draftUid], true).catch(() => {});
    }

    return NextResponse.json({ ok: true, messageId: result.messageId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "E-Mail konnte nicht gesendet werden." },
      { status: 500 },
    );
  }
}

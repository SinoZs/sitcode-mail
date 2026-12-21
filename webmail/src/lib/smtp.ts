import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { getEnv } from "./env";
import { appendRawMessage, findSpecialUseFolder, type MailCredentials } from "./imap";
import { htmlToPlainText, sanitizeOutgoingHtml } from "./sanitize";

export type OutgoingAttachment = {
  filename: string;
  contentType: string;
  content: Buffer;
};

export type SendEmailInput = {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html: string;
  text?: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: OutgoingAttachment[];
  displayName?: string;
};

function sanitizeFilename(name: string): string {
  return name.replace(/[^\w.\-\s()äöüÄÖÜß]/g, "_").slice(0, 160) || "anhang.bin";
}

function buildMailOptions(creds: MailCredentials, input: SendEmailInput) {
  const cleanHtml = sanitizeOutgoingHtml(input.html);
  const plainText = input.text?.trim() || htmlToPlainText(cleanHtml);
  const fromHeader = input.displayName
    ? `"${input.displayName.replace(/"/g, "")}" <${creds.email}>`
    : creds.email;

  return {
    from: fromHeader,
    to: input.to.join(", "),
    cc: input.cc && input.cc.length > 0 ? input.cc.join(", ") : undefined,
    bcc: input.bcc && input.bcc.length > 0 ? input.bcc.join(", ") : undefined,
    subject: input.subject || "(Kein Betreff)",
    text: plainText,
    html: cleanHtml,
    inReplyTo: input.inReplyTo || undefined,
    references: input.references && input.references.length > 0 ? input.references : undefined,
    attachments: (input.attachments || []).map((att) => ({
      filename: sanitizeFilename(att.filename),
      content: att.content,
      contentType: att.contentType || "application/octet-stream",
    })),
  };
}

export async function sendMail(
  creds: MailCredentials,
  input: SendEmailInput,
): Promise<{ messageId: string }> {
  const env = getEnv();
  const transporter = nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpSecure,
    auth: {
      user: creds.email,
      pass: creds.password,
    },
    tls: {
      rejectUnauthorized: env.smtpTlsRejectUnauthorized,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  });

  const mailOptions = buildMailOptions(creds, input);
  const info = await transporter.sendMail(mailOptions);

  // Kopie im tatsächlichen IMAP-Sent-Ordner (z. B. "Sent Items" oder "Sent") ablegen (ohne BCC-Header)
  try {
    const sentFolder = await findSpecialUseFolder(creds, "\\Sent", "Sent");
    const sentOptions = { ...mailOptions, bcc: undefined, messageId: info.messageId };
    const raw = await new MailComposer(sentOptions).compile().build();
    await appendRawMessage(creds, sentFolder, raw, ["\\Seen"]);
  } catch {
    // Versand war erfolgreich; Sent-Ablage nicht abbrechen lassen
  }

  return { messageId: info.messageId };
}

export async function buildDraftMime(
  creds: MailCredentials,
  input: Omit<SendEmailInput, "to"> & { to?: string[] },
): Promise<Buffer> {
  const mailOptions = buildMailOptions(creds, {
    ...input,
    to: input.to ?? [],
  });
  return new MailComposer(mailOptions).compile().build();
}

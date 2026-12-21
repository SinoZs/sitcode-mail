import { NextResponse } from "next/server";
import { z } from "zod";
import { appendRawMessage, deleteMessages, findSpecialUseFolder } from "@/lib/imap";
import { requireAuthenticatedRequest } from "@/lib/session";
import { buildDraftMime } from "@/lib/smtp";

const draftSchema = z.object({
  to: z.array(z.string()).default([]),
  cc: z.array(z.string()).default([]),
  bcc: z.array(z.string()).default([]),
  subject: z.string().max(500).default(""),
  html: z.string().max(500_000).default(""),
  previousUid: z.number().int().positive().nullable().optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = draftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ungültiger Entwurf." }, { status: 400 });
  }

  try {
    const raw = await buildDraftMime(auth.session, {
      to: parsed.data.to,
      cc: parsed.data.cc,
      bcc: parsed.data.bcc,
      subject: parsed.data.subject,
      html: parsed.data.html,
      displayName: auth.session.displayName,
    });

    const draftsFolder = await findSpecialUseFolder(auth.session, "\\Drafts", "Drafts");
    const newUid = await appendRawMessage(auth.session, draftsFolder, raw, ["\\Draft", "\\Seen"]);

    if (parsed.data.previousUid) {
      await deleteMessages(auth.session, draftsFolder, [parsed.data.previousUid], true).catch(() => {});
    }

    return NextResponse.json({ ok: true, uid: newUid });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Entwurf konnte nicht gespeichert werden." },
      { status: 500 },
    );
  }
}

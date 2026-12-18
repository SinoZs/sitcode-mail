import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteMessages, getMessage, moveMessages, updateMessageFlags } from "@/lib/imap";
import { requireAuthenticatedRequest } from "@/lib/session";

type RouteContext = {
  params: Promise<{ uid: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedRequest(request, { checkCsrf: false });
  if ("error" in auth) return auth.error;

  const { uid: uidRaw } = await context.params;
  const uid = Number.parseInt(uidRaw, 10);
  if (!Number.isFinite(uid) || uid <= 0) {
    return NextResponse.json({ error: "Ungültige Nachrichten-UID." }, { status: 400 });
  }

  const url = new URL(request.url);
  const folder = url.searchParams.get("folder") || "INBOX";
  const allowExternalImages = url.searchParams.get("externalImages") === "1";

  try {
    const message = await getMessage(auth.session, folder, uid, { allowExternalImages });
    if (!message) {
      return NextResponse.json({ error: "Nachricht nicht gefunden." }, { status: 404 });
    }
    return NextResponse.json({ message });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Nachricht konnte nicht geladen werden." },
      { status: 500 },
    );
  }
}

const patchSchema = z.object({
  folder: z.string().min(1).default("INBOX"),
  seen: z.boolean().optional(),
  flagged: z.boolean().optional(),
  moveTo: z.string().min(1).optional(),
});

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const { uid: uidRaw } = await context.params;
  const uid = Number.parseInt(uidRaw, 10);
  if (!Number.isFinite(uid) || uid <= 0) {
    return NextResponse.json({ error: "Ungültige Nachrichten-UID." }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ungültige Parameter." }, { status: 400 });
  }

  try {
    if (parsed.data.seen !== undefined || parsed.data.flagged !== undefined) {
      await updateMessageFlags(auth.session, parsed.data.folder, [uid], {
        seen: parsed.data.seen,
        flagged: parsed.data.flagged,
      });
    }
    if (parsed.data.moveTo) {
      await moveMessages(auth.session, parsed.data.folder, parsed.data.moveTo, [uid]);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Aktion fehlgeschlagen." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const { uid: uidRaw } = await context.params;
  const uid = Number.parseInt(uidRaw, 10);
  if (!Number.isFinite(uid) || uid <= 0) {
    return NextResponse.json({ error: "Ungültige Nachrichten-UID." }, { status: 400 });
  }

  const url = new URL(request.url);
  const folder = url.searchParams.get("folder") || "INBOX";
  const permanent = url.searchParams.get("permanent") === "1";

  try {
    await deleteMessages(auth.session, folder, [uid], permanent);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Löschen fehlgeschlagen." },
      { status: 500 },
    );
  }
}

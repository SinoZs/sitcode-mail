import { NextResponse } from "next/server";
import { z } from "zod";
import { anonymizeIp } from "@/lib/crypto";
import { recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rate-limit";
import { requireAuthenticatedRequest } from "@/lib/session";
import { deleteQueuedMessage, listQueuedMessages } from "@/lib/stalwart";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, {
    requireAdmin: true,
    checkCsrf: false,
  });
  if ("error" in auth) return auth.error;

  try {
    const queue = await listQueuedMessages({
      user: auth.session.email,
      password: auth.session.password,
    });
    return NextResponse.json({ queue });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Warteschlange konnte nicht geladen werden." },
      { status: 500 },
    );
  }
}

const deleteSchema = z.object({
  id: z.string().min(1),
});

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { requireAdmin: true });
  if ("error" in auth) return auth.error;

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Nachrichten-ID erforderlich." }, { status: 400 });
  }

  try {
    await deleteQueuedMessage(parsed.data.id, {
      user: auth.session.email,
      password: auth.session.password,
    });
    recordAuditLog({
      actorEmail: auth.session.email,
      action: "admin_queue_deleted",
      target: parsed.data.id,
      ipHash: anonymizeIp(getClientIp(request)),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Eintrag konnte nicht entfernt werden." },
      { status: 400 },
    );
  }
}

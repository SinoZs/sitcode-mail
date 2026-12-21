import { NextResponse } from "next/server";
import { z } from "zod";
import { anonymizeIp } from "@/lib/crypto";
import { recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rate-limit";
import { requireAuthenticatedRequest } from "@/lib/session";
import { deleteMailboxAccount, updateMailboxAccount } from "@/lib/stalwart";

type RouteContext = {
  params: Promise<{ id: string }>;
};

const patchSchema = z.object({
  displayName: z.string().max(120).optional(),
  isAdmin: z.boolean().optional(),
  quotaMb: z.number().int().min(0).max(1_000_000).nullable().optional(),
  aliases: z.array(z.string().max(120)).max(30).optional(),
  newPassword: z.string().min(10, "Passwort mindestens 10 Zeichen.").max(256).optional(),
  disabled: z.boolean().optional(),
});

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedRequest(request, { requireAdmin: true });
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ungültige Parameter." },
      { status: 400 },
    );
  }

  try {
    await updateMailboxAccount(id, parsed.data, {
      user: auth.session.email,
      password: auth.session.password,
    });
    recordAuditLog({
      actorEmail: auth.session.email,
      action: "admin_account_updated",
      target: id,
      ipHash: anonymizeIp(getClientIp(request)),
      details: Object.keys(parsed.data).join(","),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Aktualisierung fehlgeschlagen." },
      { status: 400 },
    );
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedRequest(request, { requireAdmin: true });
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  try {
    await deleteMailboxAccount(id, {
      user: auth.session.email,
      password: auth.session.password,
    });
    recordAuditLog({
      actorEmail: auth.session.email,
      action: "admin_account_deleted",
      target: id,
      ipHash: anonymizeIp(getClientIp(request)),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Löschen fehlgeschlagen." },
      { status: 400 },
    );
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { anonymizeIp } from "@/lib/crypto";
import {
  deleteForwardingRule,
  listForwardingRules,
  recordAuditLog,
  upsertForwardingRule,
} from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getClientIp } from "@/lib/rate-limit";
import { requireAuthenticatedRequest } from "@/lib/session";
import { createOrUpdateForwardingGroup, deleteMailboxAccount } from "@/lib/stalwart";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, {
    requireAdmin: true,
    checkCsrf: false,
  });
  if ("error" in auth) return auth.error;

  return NextResponse.json({ rules: listForwardingRules() });
}

const upsertSchema = z.object({
  sourceLocalPart: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Ungültige Quelladresse."),
  targetEmails: z.array(z.string().trim().email()).min(1, "Mindestens eine Zieladresse angeben.").max(20),
  enabled: z.boolean().default(true),
});

export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { requireAdmin: true });
  if ("error" in auth) return auth.error;

  const parsed = upsertSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ungültige Weiterleitung." },
      { status: 400 },
    );
  }

  const env = getEnv();
  const sourceEmail = `${parsed.data.sourceLocalPart.toLowerCase()}@${env.mailDomain}`;
  const existing = listForwardingRules().find((r) => r.sourceEmail === sourceEmail);

  try {
    const groupId = await createOrUpdateForwardingGroup(
      parsed.data.sourceLocalPart,
      `Weiterleitung -> ${parsed.data.targetEmails.join(", ")}`,
      existing?.stalwartGroupId,
      { user: auth.session.email, password: auth.session.password },
    );
    upsertForwardingRule(sourceEmail, parsed.data.targetEmails, parsed.data.enabled, groupId || null);

    recordAuditLog({
      actorEmail: auth.session.email,
      action: "admin_forwarding_saved",
      target: sourceEmail,
      ipHash: anonymizeIp(getClientIp(request)),
    });

    return NextResponse.json({ rules: listForwardingRules() }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Weiterleitung konnte nicht gespeichert werden." },
      { status: 400 },
    );
  }
}

const deleteSchema = z.object({
  id: z.number().int().positive(),
});

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { requireAdmin: true });
  if ("error" in auth) return auth.error;

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ungültige Regel-ID." }, { status: 400 });
  }

  const removed = deleteForwardingRule(parsed.data.id);
  if (removed?.stalwartGroupId) {
    await deleteMailboxAccount(removed.stalwartGroupId, {
      user: auth.session.email,
      password: auth.session.password,
    }).catch(() => {});
  }

  recordAuditLog({
    actorEmail: auth.session.email,
    action: "admin_forwarding_deleted",
    target: removed?.sourceEmail || String(parsed.data.id),
    ipHash: anonymizeIp(getClientIp(request)),
  });

  return NextResponse.json({ rules: listForwardingRules() });
}

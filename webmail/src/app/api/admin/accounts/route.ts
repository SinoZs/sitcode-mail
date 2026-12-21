import { NextResponse } from "next/server";
import { z } from "zod";
import { anonymizeIp } from "@/lib/crypto";
import { recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rate-limit";
import { requireAuthenticatedRequest } from "@/lib/session";
import { createMailboxAccount, listAccounts } from "@/lib/stalwart";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, {
    requireAdmin: true,
    checkCsrf: false,
  });
  if ("error" in auth) return auth.error;

  try {
    const accounts = await listAccounts({
      user: auth.session.email,
      password: auth.session.password,
    });
    const users = accounts
      .filter((a) => a["@type"] === "User")
      .map((a) => ({
        id: a.id,
        name: a.name,
        emailAddress: a.emailAddress,
        description: a.description || "",
        isAdmin:
          a.roles?.["@type"] === "Admin" ||
          a.roles?.["@type"] === "SystemAdmin" ||
          a.roles?.["@type"] === "SuperAdmin",
        disabled: !a.credentials || Object.keys(a.credentials).length === 0,
        usedDiskQuota: a.usedDiskQuota || 0,
        diskQuota: a.quotas?.maxDiskQuota || null,
        aliases: Object.values(a.aliases || {}).map((al) => al.name),
        createdAt: a.createdAt || null,
      }));
    return NextResponse.json({ accounts: users });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Konten konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}

const createSchema = z.object({
  localPart: z
    .string()
    .trim()
    .min(1, "Benutzername erforderlich.")
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Nur Buchstaben, Zahlen, Punkt, Unterstrich und Bindestrich erlaubt."),
  password: z.string().min(10, "Passwort muss mindestens 10 Zeichen lang sein.").max(256),
  displayName: z.string().max(120).optional(),
  isAdmin: z.boolean().optional(),
  quotaMb: z.number().int().min(0).max(1_000_000).optional(),
  aliases: z.array(z.string().max(120)).max(30).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { requireAdmin: true });
  if ("error" in auth) return auth.error;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ungültige Eingaben." },
      { status: 400 },
    );
  }

  try {
    const created = await createMailboxAccount(parsed.data, {
      user: auth.session.email,
      password: auth.session.password,
    });
    recordAuditLog({
      actorEmail: auth.session.email,
      action: "admin_account_created",
      target: created?.emailAddress || parsed.data.localPart,
      ipHash: anonymizeIp(getClientIp(request)),
    });
    return NextResponse.json({ account: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Postfach konnte nicht erstellt werden." },
      { status: 400 },
    );
  }
}

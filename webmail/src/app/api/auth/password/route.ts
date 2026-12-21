import { NextResponse } from "next/server";
import { z } from "zod";
import { anonymizeIp } from "@/lib/crypto";
import { recordAuditLog } from "@/lib/db";
import { verifyImapCredentials } from "@/lib/imap";
import { getClientIp } from "@/lib/rate-limit";
import {
  attachSessionCookies,
  createSessionPayload,
  requireAuthenticatedRequest,
} from "@/lib/session";
import { getAccountByEmail, updateMailboxAccount } from "@/lib/stalwart";

const schema = z.object({
  currentPassword: z.string().min(1, "Aktuelles Passwort erforderlich."),
  newPassword: z
    .string()
    .min(10, "Das neue Passwort muss mindestens 10 Zeichen lang sein.")
    .max(256),
});

export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;
  const { session } = auth;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ungültige Eingaben." },
      { status: 400 },
    );
  }

  const valid = await verifyImapCredentials(session.email, parsed.data.currentPassword);
  if (!valid) {
    return NextResponse.json({ error: "Aktuelles Passwort ist falsch." }, { status: 401 });
  }

  const stalwartAuth =
    session.role === "admin"
      ? { user: session.email, password: parsed.data.currentPassword }
      : undefined;

  const account = await getAccountByEmail(session.email, stalwartAuth);
  if (!account) {
    return NextResponse.json({ error: "Postfach in Stalwart nicht gefunden." }, { status: 404 });
  }

  await updateMailboxAccount(account.id, { newPassword: parsed.data.newPassword }, stalwartAuth);

  recordAuditLog({
    actorEmail: session.email,
    action: "password_changed",
    ipHash: anonymizeIp(getClientIp(request)),
  });

  // Session mit neuem Passwort erneuern
  const nextSession = createSessionPayload({
    email: session.email,
    password: parsed.data.newPassword,
    displayName: session.displayName,
    role: session.role,
  });

  const response = NextResponse.json({ ok: true });
  attachSessionCookies(response, nextSession);
  return response;
}

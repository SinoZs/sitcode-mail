import { NextResponse } from "next/server";
import { z } from "zod";
import { anonymizeIp } from "@/lib/crypto";
import { getUserSettings, recordAuditLog, saveUserTotp } from "@/lib/db";
import { verifyImapCredentials } from "@/lib/imap";
import { getClientIp } from "@/lib/rate-limit";
import { requireAuthenticatedRequest } from "@/lib/session";
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from "@/lib/totp";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { checkCsrf: false });
  if ("error" in auth) return auth.error;
  const settings = getUserSettings(auth.session.email);
  return NextResponse.json({ enabled: settings.totpEnabled });
}

/**
 * Startet die 2FA-Einrichtung und gibt Secret + otpauth-URI zurück (noch nicht aktiviert).
 */
export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const secret = generateTotpSecret();
  saveUserTotp(auth.session.email, secret, false);

  return NextResponse.json({
    secret,
    otpauthUri: buildOtpAuthUri(auth.session.email, secret),
  });
}

const confirmSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Bitte einen 6-stelligen Code eingeben."),
});

/**
 * Bestätigt den ersten TOTP-Code und aktiviert 2FA.
 */
export async function PUT(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = confirmSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ungültiger Code." },
      { status: 400 },
    );
  }

  const settings = getUserSettings(auth.session.email);
  if (!settings.totpSecret) {
    return NextResponse.json({ error: "Bitte starte zuerst die 2FA-Einrichtung." }, { status: 400 });
  }

  if (!verifyTotpCode(settings.totpSecret, parsed.data.code)) {
    return NextResponse.json({ error: "Der eingegebene Code ist ungültig." }, { status: 400 });
  }

  saveUserTotp(auth.session.email, settings.totpSecret, true);
  recordAuditLog({
    actorEmail: auth.session.email,
    action: "2fa_enabled",
    ipHash: anonymizeIp(getClientIp(request)),
  });

  return NextResponse.json({ enabled: true });
}

const disableSchema = z.object({
  password: z.string().min(1, "Passwort erforderlich."),
});

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = disableSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Passwort erforderlich." }, { status: 400 });
  }

  const valid = await verifyImapCredentials(auth.session.email, parsed.data.password);
  if (!valid) {
    return NextResponse.json({ error: "Passwort ist falsch." }, { status: 401 });
  }

  saveUserTotp(auth.session.email, null, false);
  recordAuditLog({
    actorEmail: auth.session.email,
    action: "2fa_disabled",
    ipHash: anonymizeIp(getClientIp(request)),
  });

  return NextResponse.json({ enabled: false });
}

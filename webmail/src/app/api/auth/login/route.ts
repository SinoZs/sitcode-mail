import { NextResponse } from "next/server";
import { z } from "zod";
import { anonymizeIp } from "@/lib/crypto";
import { getUserSettings, recordAuditLog } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { verifyImapCredentials } from "@/lib/imap";
import { checkRateLimit, getClientIp, resetRateLimit } from "@/lib/rate-limit";
import { attachSessionCookies, createSessionPayload } from "@/lib/session";
import { isAccountAdmin } from "@/lib/stalwart";
import { verifyTotpCode } from "@/lib/totp";

const loginSchema = z.object({
  email: z.string().email("Bitte eine gültige E-Mail-Adresse eingeben.").max(254),
  password: z.string().min(1, "Bitte ein Passwort eingeben.").max(512),
  totpCode: z.string().max(12).optional(),
});

export async function POST(request: Request) {
  const env = getEnv();
  const ip = getClientIp(request);
  const ipKey = `login:ip:${ip}`;

  const ipLimit = checkRateLimit(ipKey, env.rateLimitLoginMax, env.rateLimitLoginWindowMs, false);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      {
        error: `Zu viele Anmeldeversuche. Bitte warte ${ipLimit.retryAfterSec} Sekunden.`,
      },
      { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ungültige Eingaben." },
      { status: 400 },
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const { password, totpCode } = parsed.data;
  const userKey = `login:user:${email}`;

  const userLimit = checkRateLimit(
    userKey,
    env.rateLimitLoginMax,
    env.rateLimitLoginWindowMs,
    false,
  );
  if (!userLimit.allowed) {
    return NextResponse.json(
      {
        error: `Konto vorübergehend gesperrt. Bitte warte ${userLimit.retryAfterSec} Sekunden.`,
      },
      { status: 429, headers: { "Retry-After": String(userLimit.retryAfterSec) } },
    );
  }

  const valid = await verifyImapCredentials(email, password);
  if (!valid) {
    checkRateLimit(ipKey, env.rateLimitLoginMax, env.rateLimitLoginWindowMs, true);
    checkRateLimit(userKey, env.rateLimitLoginMax, env.rateLimitLoginWindowMs, true);
    recordAuditLog({
      actorEmail: email,
      action: "login_failed",
      ipHash: anonymizeIp(ip),
    });
    return NextResponse.json(
      { error: "E-Mail-Adresse oder Passwort ist falsch." },
      { status: 401 },
    );
  }

  // Optionale 2FA prüfen
  const settings = getUserSettings(email);
  if (settings.totpEnabled && settings.totpSecret) {
    if (!totpCode?.trim()) {
      return NextResponse.json(
        { requiresTwoFactor: true, message: "Bitte gib deinen 6-stelligen 2FA-Code ein." },
        { status: 200 },
      );
    }
    if (!verifyTotpCode(settings.totpSecret, totpCode)) {
      checkRateLimit(ipKey, env.rateLimitLoginMax, env.rateLimitLoginWindowMs, true);
      recordAuditLog({
        actorEmail: email,
        action: "login_2fa_failed",
        ipHash: anonymizeIp(ip),
      });
      return NextResponse.json(
        { requiresTwoFactor: true, error: "Ungültiger 2FA-Code." },
        { status: 401 },
      );
    }
  }

  resetRateLimit(userKey);

  const { isAdmin, displayName } = await isAccountAdmin(email, password);
  const session = createSessionPayload({
    email,
    password,
    displayName,
    role: isAdmin ? "admin" : "user",
  });

  recordAuditLog({
    actorEmail: email,
    action: "login_success",
    ipHash: anonymizeIp(ip),
  });

  const response = NextResponse.json({
    authenticated: true,
    user: {
      email: session.email,
      displayName: session.displayName,
      role: session.role,
    },
  });
  attachSessionCookies(response, session);
  return response;
}

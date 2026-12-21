import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { decryptString, encryptString, generateRandomToken, timingSafeEqualStr } from "./crypto";
import { getEnv } from "./env";
import { isAccountAdmin } from "./stalwart";

export const SESSION_COOKIE_NAME = "sitcode_mail_session";
export const CSRF_COOKIE_NAME = "sitcode_mail_csrf";

export type SessionRole = "admin" | "user";

export type MailSession = {
  email: string;
  password: string;
  displayName: string;
  role: SessionRole;
  csrfToken: string;
  issuedAt: number;
  expiresAt: number;
};

export function encodeSessionCookie(session: MailSession): string {
  return encryptString(JSON.stringify(session));
}

export function decodeSessionCookie(value: string): MailSession | null {
  const raw = decryptString(value);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as MailSession;
    if (
      !parsed ||
      typeof parsed.email !== "string" ||
      typeof parsed.password !== "string" ||
      typeof parsed.csrfToken !== "string" ||
      typeof parsed.expiresAt !== "number"
    ) {
      return null;
    }
    if (Date.now() > parsed.expiresAt) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createSessionPayload(params: {
  email: string;
  password: string;
  displayName: string;
  role: SessionRole;
}): MailSession {
  const now = Date.now();
  return {
    email: params.email.toLowerCase(),
    password: params.password,
    displayName: params.displayName,
    role: params.role,
    csrfToken: generateRandomToken(24),
    issuedAt: now,
    expiresAt: now + getEnv().sessionTtlMs,
  };
}

export function attachSessionCookies(response: NextResponse, session: MailSession) {
  const { cookieSecure, sessionTtlMs } = getEnv();
  const maxAge = Math.floor(sessionTtlMs / 1000);

  response.cookies.set(SESSION_COOKIE_NAME, encodeSessionCookie(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure,
    path: "/",
    maxAge,
  });

  // Nicht-HttpOnly CSRF-Token-Cookie für Double-Submit + Header-Prüfung
  response.cookies.set(CSRF_COOKIE_NAME, session.csrfToken, {
    httpOnly: false,
    sameSite: "lax",
    secure: cookieSecure,
    path: "/",
    maxAge,
  });
}

export function clearSessionCookies(response: NextResponse) {
  const { cookieSecure } = getEnv();
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure,
    path: "/",
    maxAge: 0,
  });
  response.cookies.set(CSRF_COOKIE_NAME, "", {
    httpOnly: false,
    sameSite: "lax",
    secure: cookieSecure,
    path: "/",
    maxAge: 0,
  });
}

export async function getSession(): Promise<MailSession | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  return decodeSessionCookie(raw);
}

/**
 * Prüft Session + CSRF-Token (für alle zustandsändernden POST/PUT/PATCH/DELETE-Anfragen).
 */
export async function requireAuthenticatedRequest(
  request: Request,
  options: { requireAdmin?: boolean; checkCsrf?: boolean } = {},
): Promise<{ session: MailSession } | { error: NextResponse }> {
  const session = await getSession();
  if (!session) {
    return {
      error: NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 }),
    };
  }

  if (options.requireAdmin && session.role !== "admin") {
    const check = await isAccountAdmin(session.email, session.password, {
      allowEnvFallback: false,
    });
    if (!check.isAdmin) {
      return {
        error: NextResponse.json(
          { error: "Administratorrechte erforderlich." },
          { status: 403 },
        ),
      };
    }
  }

  const checkCsrf = options.checkCsrf ?? request.method !== "GET";
  if (checkCsrf) {
    const headerToken = request.headers.get("x-csrf-token") || "";
    if (!headerToken || !timingSafeEqualStr(headerToken, session.csrfToken)) {
      return {
        error: NextResponse.json(
          { error: "Ungültiges CSRF-Token. Bitte Seite neu laden." },
          { status: 403 },
        ),
      };
    }
  }

  return { session };
}

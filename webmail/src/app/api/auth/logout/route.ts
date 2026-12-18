import { NextResponse } from "next/server";
import { anonymizeIp } from "@/lib/crypto";
import { recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rate-limit";
import { clearSessionCookies, getSession, requireAuthenticatedRequest } from "@/lib/session";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { checkCsrf: true });
  const session = "session" in auth ? auth.session : await getSession();

  if (session) {
    recordAuditLog({
      actorEmail: session.email,
      action: "logout",
      ipHash: anonymizeIp(getClientIp(request)),
    });
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookies(response);
  return response;
}

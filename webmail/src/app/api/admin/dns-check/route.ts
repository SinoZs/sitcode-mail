import { NextResponse } from "next/server";
import { runDnsChecks } from "@/lib/dns-check";
import { requireAuthenticatedRequest } from "@/lib/session";
import { getPrimaryDomain } from "@/lib/stalwart";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, {
    requireAdmin: true,
    checkCsrf: false,
  });
  if ("error" in auth) return auth.error;

  try {
    const [checks, domain] = await Promise.all([
      runDnsChecks(),
      getPrimaryDomain({ user: auth.session.email, password: auth.session.password }).catch(() => null),
    ]);
    return NextResponse.json({
      checks,
      dnsZoneFile: domain?.dnsZoneFile || null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "DNS-Prüfung fehlgeschlagen." },
      { status: 500 },
    );
  }
}

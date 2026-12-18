import { NextResponse } from "next/server";
import { getUserSettings } from "@/lib/db";
import { getSession } from "@/lib/session";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  const settings = getUserSettings(session.email);
  return NextResponse.json({
    authenticated: true,
    user: {
      email: session.email,
      displayName: session.displayName,
      role: session.role,
      totpEnabled: settings.totpEnabled,
      signatureHtml: settings.signatureHtml,
    },
  });
}

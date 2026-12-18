import { NextResponse } from "next/server";
import { listMessages } from "@/lib/imap";
import { requireAuthenticatedRequest } from "@/lib/session";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { checkCsrf: false });
  if ("error" in auth) return auth.error;

  const url = new URL(request.url);
  const folder = url.searchParams.get("folder") || "INBOX";
  const search = url.searchParams.get("q") || "";
  const page = Number.parseInt(url.searchParams.get("page") || "1", 10) || 1;
  const pageSize = Number.parseInt(url.searchParams.get("pageSize") || "50", 10) || 50;

  try {
    const data = await listMessages(auth.session, folder, { search, page, pageSize });
    return NextResponse.json({ folder, ...data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "E-Mails konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}

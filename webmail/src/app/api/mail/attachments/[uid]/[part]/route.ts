import { NextResponse } from "next/server";
import { downloadAttachment } from "@/lib/imap";
import { requireAuthenticatedRequest } from "@/lib/session";

type RouteContext = {
  params: Promise<{ uid: string; part: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAuthenticatedRequest(request, { checkCsrf: false });
  if ("error" in auth) return auth.error;

  const { uid: uidRaw, part: partRaw } = await context.params;
  const uid = Number.parseInt(uidRaw, 10);
  const index = Number.parseInt(partRaw, 10);

  if (!Number.isFinite(uid) || uid <= 0 || !Number.isFinite(index) || index < 0) {
    return NextResponse.json({ error: "Ungültiger Anhang-Verweis." }, { status: 400 });
  }

  const url = new URL(request.url);
  const folder = url.searchParams.get("folder") || "INBOX";

  try {
    const att = await downloadAttachment(auth.session, folder, uid, index);
    if (!att) {
      return NextResponse.json({ error: "Anhang nicht gefunden." }, { status: 404 });
    }

    const safeName = att.filename.replace(/["\\\r\n]/g, "_");
    return new NextResponse(new Uint8Array(att.content), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Download fehlgeschlagen." },
      { status: 500 },
    );
  }
}

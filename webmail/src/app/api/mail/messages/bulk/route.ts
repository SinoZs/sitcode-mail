import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteMessages, moveMessages, updateMessageFlags } from "@/lib/imap";
import { requireAuthenticatedRequest } from "@/lib/session";

const bulkSchema = z.object({
  folder: z.string().min(1),
  uids: z.array(z.number().int().positive()).min(1).max(200),
  action: z.enum(["markSeen", "markUnseen", "flag", "unflag", "move", "delete", "deletePermanent"]),
  targetFolder: z.string().min(1).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = bulkSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ungültige Mehrfachaktion." }, { status: 400 });
  }

  const { folder, uids, action, targetFolder } = parsed.data;

  try {
    switch (action) {
      case "markSeen":
        await updateMessageFlags(auth.session, folder, uids, { seen: true });
        break;
      case "markUnseen":
        await updateMessageFlags(auth.session, folder, uids, { seen: false });
        break;
      case "flag":
        await updateMessageFlags(auth.session, folder, uids, { flagged: true });
        break;
      case "unflag":
        await updateMessageFlags(auth.session, folder, uids, { flagged: false });
        break;
      case "move":
        if (!targetFolder) {
          return NextResponse.json({ error: "Zielordner erforderlich." }, { status: 400 });
        }
        await moveMessages(auth.session, folder, targetFolder, uids);
        break;
      case "delete":
        await deleteMessages(auth.session, folder, uids, false);
        break;
      case "deletePermanent":
        await deleteMessages(auth.session, folder, uids, true);
        break;
    }
    return NextResponse.json({ ok: true, affected: uids.length });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Mehrfachaktion fehlgeschlagen." },
      { status: 500 },
    );
  }
}

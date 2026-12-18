import { NextResponse } from "next/server";
import { z } from "zod";
import { createFolder, deleteFolder, listFolders } from "@/lib/imap";
import { requireAuthenticatedRequest } from "@/lib/session";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { checkCsrf: false });
  if ("error" in auth) return auth.error;
  try {
    const folders = await listFolders(auth.session);
    return NextResponse.json({ folders });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ordner konnten nicht geladen werden." },
      { status: 500 },
    );
  }
}

const createSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Ordnername erforderlich.")
    .max(64, "Ordnername zu lang.")
    .regex(/^[^\\/*?<>|]+$/, "Ungültige Zeichen im Ordnernamen."),
});

export async function POST(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Ungültiger Ordnername." },
      { status: 400 },
    );
  }

  try {
    await createFolder(auth.session, parsed.data.name);
    const folders = await listFolders(auth.session);
    return NextResponse.json({ folders }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ordner konnte nicht erstellt werden." },
      { status: 400 },
    );
  }
}

const deleteSchema = z.object({
  path: z.string().min(1),
});

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ordnerpfad erforderlich." }, { status: 400 });
  }

  try {
    await deleteFolder(auth.session, parsed.data.path);
    const folders = await listFolders(auth.session);
    return NextResponse.json({ folders });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ordner konnte nicht gelöscht werden." },
      { status: 400 },
    );
  }
}

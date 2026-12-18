import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserSettings, saveUserSignature } from "@/lib/db";
import { htmlToPlainText, sanitizeOutgoingHtml } from "@/lib/sanitize";
import { requireAuthenticatedRequest } from "@/lib/session";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, { checkCsrf: false });
  if ("error" in auth) return auth.error;
  const settings = getUserSettings(auth.session.email);
  return NextResponse.json({
    signatureHtml: settings.signatureHtml,
    signatureText: settings.signatureText,
  });
}

const schema = z.object({
  signatureHtml: z.string().max(10_000),
});

export async function PUT(request: Request) {
  const auth = await requireAuthenticatedRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ungültige Signatur." }, { status: 400 });
  }

  const cleanHtml = sanitizeOutgoingHtml(parsed.data.signatureHtml);
  const plainText = htmlToPlainText(cleanHtml);
  saveUserSignature(auth.session.email, cleanHtml, plainText);

  return NextResponse.json({
    signatureHtml: cleanHtml,
    signatureText: plainText,
  });
}

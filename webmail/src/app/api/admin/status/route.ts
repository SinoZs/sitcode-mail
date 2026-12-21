import { NextResponse } from "next/server";
import { listRecentAuditLogs } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { listFolders } from "@/lib/imap";
import { requireAuthenticatedRequest } from "@/lib/session";
import { getServerStatus } from "@/lib/stalwart";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedRequest(request, {
    requireAdmin: true,
    checkCsrf: false,
  });
  if ("error" in auth) return auth.error;

  try {
    const status = await getServerStatus({
      user: auth.session.email,
      password: auth.session.password,
    });
    const env = getEnv();

    // Spam-Ordner-Statistik des Admin-Postfachs + Audit-Logs
    let spamFolderCount = 0;
    try {
      const folders = await listFolders(auth.session);
      const junk = folders.find(
        (f) => f.specialUse === "\\Junk" || f.path.toLowerCase() === "junk" || f.path.toLowerCase() === "spam",
      );
      spamFolderCount = junk?.total ?? 0;
    } catch {
      // ignore
    }

    return NextResponse.json({
      ...status,
      mailDomain: env.mailDomain,
      mailHostname: env.mailHostname,
      spamStats: {
        filterActive: true,
        junkMessagesAdminMailbox: spamFolderCount,
        dkimAutomatic: status.primaryDomain?.dkimManagement?.["@type"] === "Automatic",
        openRelayBlocked: status.primaryDomain?.allowRelaying === false,
      },
      auditLogs: listRecentAuditLogs(30),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Serverstatus nicht erreichbar." },
      { status: 500 },
    );
  }
}

import { redirect } from "next/navigation";
import { MailWorkspace } from "@/components/MailWorkspace";
import { getUserSettings } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAccountAdmin } from "@/lib/stalwart";

export default async function MailPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  let effectiveRole = session.role;
  if (effectiveRole !== "admin") {
    const check = await isAccountAdmin(session.email, session.password, {
      allowEnvFallback: false,
    });
    if (check.isAdmin) {
      effectiveRole = "admin";
    }
  }

  const settings = getUserSettings(session.email);

  return (
    <MailWorkspace
      user={{
        email: session.email,
        displayName: session.displayName,
        role: effectiveRole,
        totpEnabled: settings.totpEnabled,
        signatureHtml: settings.signatureHtml,
      }}
    />
  );
}

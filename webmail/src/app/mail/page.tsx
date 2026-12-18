import { redirect } from "next/navigation";
import { MailWorkspace } from "@/components/MailWorkspace";
import { getUserSettings } from "@/lib/db";
import { getSession } from "@/lib/session";

export default async function MailPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const settings = getUserSettings(session.email);

  return (
    <MailWorkspace
      user={{
        email: session.email,
        displayName: session.displayName,
        role: session.role,
        totpEnabled: settings.totpEnabled,
        signatureHtml: settings.signatureHtml,
      }}
    />
  );
}

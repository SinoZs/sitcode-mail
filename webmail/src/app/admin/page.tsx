import { redirect } from "next/navigation";
import { AdminDashboard } from "@/components/AdminDashboard";
import { getSession } from "@/lib/session";
import { isAccountAdmin } from "@/lib/stalwart";

export default async function AdminPage() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }
  if (session.role !== "admin") {
    const check = await isAccountAdmin(session.email, session.password, {
      allowEnvFallback: false,
    });
    if (!check.isAdmin) {
      redirect("/mail");
    }
  }

  return <AdminDashboard adminEmail={session.email} />;
}

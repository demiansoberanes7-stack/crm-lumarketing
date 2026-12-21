import { notFound } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { PerformanceDashboard } from "@/components/settings/performance-dashboard";

export const dynamic = "force-dynamic";

export default async function PerformanceSettingsPage() {
  const session = await getSessionOrNull();
  if (!session || session.role !== "owner" || !(await isInstanceOwner(session.userId))) notFound();
  return <PerformanceDashboard />;
}

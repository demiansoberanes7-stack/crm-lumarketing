import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { IntegrationsClient } from "@/components/settings/integrations-client";

export const dynamic = "force-dynamic";

export default async function IntegrationsSettingsPage() {
  const session = await requireSession();
  if (session.role !== "owner") notFound();
  return <IntegrationsClient />;
}

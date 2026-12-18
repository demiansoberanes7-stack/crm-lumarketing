import { AdvisorPortalsClient } from "@/components/settings/advisor-portals-client";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AdvisorPortalsPage() {
  const session = await requireSession();
  return <AdvisorPortalsClient organizationId={session.organizationId} wordpressAllowed={session.role === "owner"} />;
}

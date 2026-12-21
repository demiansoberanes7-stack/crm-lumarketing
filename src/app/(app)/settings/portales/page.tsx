import { AdvisorPortalsClient } from "@/components/settings/advisor-portals-client";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AdvisorPortalsPage() {
  await requireSession();
  return <AdvisorPortalsClient />;
}

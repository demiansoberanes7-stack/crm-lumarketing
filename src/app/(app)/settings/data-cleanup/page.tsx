import { DataCleanupClient } from "@/components/settings/data-cleanup-client";
import { DataLeftoversPanel } from "@/components/settings/data-leftovers-panel";
import { getSessionOrNull } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";

export const dynamic = "force-dynamic";

export default async function DataCleanupPage() {
  const session = await getSessionOrNull();
  const operator = session?.role === "owner" && (await isInstanceOwner(session.userId));
  return (
    <div className="space-y-6">
      {operator && <DataLeftoversPanel />}
      <DataCleanupClient />
    </div>
  );
}

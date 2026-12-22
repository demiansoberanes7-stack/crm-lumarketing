import { BusinessSettingsClient } from "@/components/settings/business-client";
import { requirePageAccess } from "@/lib/auth/page-access";

export const dynamic = "force-dynamic";

export default async function BusinessSettingsPage() {
  await requirePageAccess("configuracion");
  return (
    <div className="max-w-2xl space-y-6">
      <BusinessSettingsClient />
    </div>
  );
}

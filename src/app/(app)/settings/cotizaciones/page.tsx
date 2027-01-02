import { redirect } from "next/navigation";
import { QuoteTaxSettings } from "@/components/settings/quote-tax-settings";
import { canManageTeam } from "@/lib/auth/team-roles";
import { requireSession } from "@/lib/auth/session";
import { getBusinessSettings } from "@/server/business-settings";

export const dynamic = "force-dynamic";

export default async function QuoteSettingsPage() {
  const session = await requireSession();
  if (!canManageTeam(session.role)) redirect("/settings");
  const { chargeTax } = await getBusinessSettings(session.organizationId);
  return (
    <div className="max-w-2xl space-y-6">
      <QuoteTaxSettings initial={chargeTax} />
    </div>
  );
}

import { requireSession } from "@/lib/auth/session";
import { getBusinessSettings } from "@/server/business-settings";
import { QuotesClient } from "@/components/quotes/quotes-client";

export const dynamic = "force-dynamic";

export default async function QuotesPage() {
  const session = await requireSession();
  const { chargeTax } = await getBusinessSettings(session.organizationId);
  return <QuotesClient chargeTax={chargeTax} />;
}

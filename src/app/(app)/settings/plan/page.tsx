import { notFound } from "next/navigation";
import { OwnPlan } from "@/components/settings/own-plan";
import { requireSession } from "@/lib/auth/session";
import { featureOn } from "@/server/features";
import { ownPlan } from "@/server/saas/service";

export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const session = await requireSession();
  const plan = featureOn("saas") && session.role === "owner" ? await ownPlan(session.organizationId) : null;
  if (!plan) notFound();
  return <OwnPlan plan={plan} />;
}

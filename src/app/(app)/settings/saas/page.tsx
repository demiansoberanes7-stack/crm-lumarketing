import { notFound } from "next/navigation";
import { SaasClient } from "@/components/settings/saas-client";
import { requireSession } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { featureOn } from "@/server/features";

export const dynamic = "force-dynamic";

export default async function SaasPage() {
  const session = await requireSession();
  if (!featureOn("saas") || session.role !== "owner" || !(await isInstanceOwner(session.userId))) notFound();
  return <SaasClient />;
}

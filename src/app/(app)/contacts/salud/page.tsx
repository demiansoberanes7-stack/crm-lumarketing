import { notFound } from "next/navigation";
import { HealthClient } from "@/components/health/health-client";
import { canManageTeam } from "@/lib/auth/team-roles";
import { requireSession } from "@/lib/auth/session";
import { featureOn } from "@/server/features";

export const dynamic = "force-dynamic";

export default async function HealthPage() {
  if (!featureOn("salud")) notFound();
  return <HealthClient admin={canManageTeam((await requireSession()).role)} />;
}

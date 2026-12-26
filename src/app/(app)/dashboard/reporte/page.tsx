import { notFound } from "next/navigation";
import { ReportClient } from "@/components/dashboard/report-client";
import { canManageTeam } from "@/lib/auth/team-roles";
import { requireSession } from "@/lib/auth/session";
import { PERIODS, type Period } from "@/lib/reports";
import { featureOn } from "@/server/features";

export const dynamic = "force-dynamic";

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  if (!featureOn("reportes") || !canManageTeam((await requireSession()).role)) notFound();
  const { periodo = "" } = await searchParams;
  return <ReportClient initial={(periodo in PERIODS ? periodo : "semana") as Period} />;
}

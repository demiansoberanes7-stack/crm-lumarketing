import { Suspense } from "react";
import { TraceClient } from "@/components/trace/trace-client";
import { canManageTeam } from "@/lib/auth/team-roles";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function TracePage() {
  const { role } = await requireSession();
  return <Suspense><TraceClient manager={canManageTeam(role)} /></Suspense>;
}

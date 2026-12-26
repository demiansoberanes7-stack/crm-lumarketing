import { DashboardHome } from "@/components/dashboard/dashboard-home";
import { canManageTeam } from "@/lib/auth/team-roles";
import { featureOn } from "@/server/features";
import { getViewer, requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  // `getViewer` está memorizado por petición: el layout ya lo leyó y aquí no
  // cuesta una segunda consulta.
  const viewer = await getViewer();
  const { role } = await requireSession();
  return <DashboardHome userName={viewer?.name || "Usuario"} reports={featureOn("reportes") && canManageTeam(role)} />;
}

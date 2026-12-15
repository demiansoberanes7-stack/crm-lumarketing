import { DashboardHome } from "@/components/dashboard/dashboard-home";
import { getViewer, requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  // `getViewer` está memorizado por petición: el layout ya lo leyó y aquí no
  // cuesta una segunda consulta.
  const viewer = await getViewer();
  const session = await requireSession();
  return <DashboardHome userName={viewer?.name || "Usuario"} organizationId={session.organizationId} />;
}

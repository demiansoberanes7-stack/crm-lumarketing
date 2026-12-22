import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { DashboardInmobiliario } from "@/components/inmobiliaria/dashboard-inmobiliario";
import { getViewer } from "@/lib/auth/session";
import { requirePageAccess } from "@/lib/auth/page-access";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  await requirePageAccess("dashboard");
  const viewer = await getViewer();
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <DashboardInmobiliario />
        <div className="mt-8 border-t pt-6">
          <h2 className="mb-4 text-base font-semibold text-slate-800 dark:text-slate-100">
            Análisis integral del negocio
          </h2>
          <DashboardClient userName={viewer?.name || "Usuario"} />
        </div>
      </div>
    </div>
  );
}

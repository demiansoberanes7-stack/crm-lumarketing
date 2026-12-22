import { PageHeader } from "@/components/page-header";
import { ReportsClient } from "@/components/inmobiliaria/reports-client";
import { requirePageAccess } from "@/lib/auth/page-access";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  await requirePageAccess("reportes");
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Comercial · Analítica"
        title="Reportes Inmobiliarios"
        description="Rendimiento de ventas y rentas, conversión de prospectos y actividad por asesor."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <ReportsClient />
      </div>
    </div>
  );
}


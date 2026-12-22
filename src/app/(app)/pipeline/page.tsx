import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { PipelineTabsClient } from "@/components/inmobiliaria/pipeline-tabs-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { requirePageAccess } from "@/lib/auth/page-access";
import { isAdminRole } from "@/server/pipeline-inmobiliario/access";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  await requirePageAccess("prospectos");
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Comercial"
        title="Pipeline de Prospectos"
        description="Embudo comercial inmobiliario: prospectos, visitas, ofertas y cierres."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <PipelineTabsClient canManageStages={isAdminRole(session.role)} />
      </div>
    </div>
  );
}

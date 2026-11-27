import { PageHeader } from "@/components/page-header";
import { PipelineTabsClient } from "@/components/inmobiliaria/pipeline-tabs-client";

export const dynamic = "force-dynamic";

export default function PipelinePage() {
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Comercial"
        title="Pipeline de Prospectos"
        description="Embudo comercial inmobiliario: prospectos, visitas, ofertas y cierres."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <PipelineTabsClient />
      </div>
    </div>
  );
}

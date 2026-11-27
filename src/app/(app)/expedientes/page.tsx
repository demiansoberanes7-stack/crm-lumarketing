import { PageHeader } from "@/components/page-header";
import { DossiersClient } from "@/components/inmobiliaria/dossiers-client";

export const dynamic = "force-dynamic";

export default function ExpedientesPage() {
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Control Documental"
        title="Expedientes"
        description="Expedientes por propiedad y cliente con validación y completitud de documentos."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <DossiersClient />
      </div>
    </div>
  );
}


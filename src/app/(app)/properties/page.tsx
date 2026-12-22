import { PageHeader } from "@/components/page-header";
import { PropertiesClient } from "@/components/inmobiliaria/properties-client";
import { requirePageAccess } from "@/lib/auth/page-access";

export const dynamic = "force-dynamic";

export default async function PropertiesPage() {
  await requirePageAccess("propiedades");
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Inmuebles"
        title="Catálogo de Propiedades"
        description="Venta, renta, fichas técnicas y disponibilidad en Baja California."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <PropertiesClient />
      </div>
    </div>
  );
}


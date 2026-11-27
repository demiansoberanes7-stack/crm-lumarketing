import { PageHeader } from "@/components/page-header";
import { CatalogTabsClient } from "@/components/inmobiliaria/catalog-tabs-client";

export const dynamic = "force-dynamic";

export default function CatalogPage() {
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Inventario"
        title="Catálogo e Inmuebles"
        description="Propiedades inmobiliarias y catálogo de insumos del negocio."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <CatalogTabsClient />
      </div>
    </div>
  );
}

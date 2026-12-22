import { PageHeader } from "@/components/page-header";
import { RentalsClient } from "@/components/inmobiliaria/rentals-client";
import { requirePageAccess } from "@/lib/auth/page-access";

export const dynamic = "force-dynamic";

export default async function RentalsPage() {
  await requirePageAccess("rentas");
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Arrendamientos"
        title="Rentas y Cobranza"
        description="Gestión de contratos de arrendamiento, vencimientos y control de pagos."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <RentalsClient />
      </div>
    </div>
  );
}


import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { BookingTabsClient } from "@/components/inmobiliaria/booking-tabs-client";
import { agendaEnabled } from "@/server/agenda/flag";
import { requirePageAccess } from "@/lib/auth/page-access";

export const dynamic = "force-dynamic";

export default async function BookingsPage() {
  if (!agendaEnabled()) notFound();
  await requirePageAccess("agenda");
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Operación · Citas"
        title="Agenda y Citas"
        description="Programación de visitas a inmuebles y sincronización con asesores."
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <BookingTabsClient />
      </div>
    </div>
  );
}

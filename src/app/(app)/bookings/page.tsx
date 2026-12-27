import { notFound } from "next/navigation";
import { BookingsClient } from "@/components/bookings/bookings-client";
import { agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

export default function BookingsPage() {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!agendaEnabled()) notFound();
  return <BookingsClient />;
}

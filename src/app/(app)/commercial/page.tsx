import { CommercialRegistrationPage } from "@/components/commercial/registration-page";
import { requireSession } from "@/lib/auth/session";

export const metadata = {
  // El `template` del layout raíz añade la marca del negocio: aquí solo va la
  // sección. Escribir la empresa a mano dejaba de ser white-label.
  title: "Registros comerciales",
};

export default async function CommercialPage() {
  const session = await requireSession();
  return <CommercialRegistrationPage canManageCosts={session.role === "owner" || session.role === "admin"} />;
}

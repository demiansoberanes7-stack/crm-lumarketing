import { ContactsClient } from "@/components/contacts/contacts-client";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function ProspectosPage() {
  const session = await requireSession();
  return <ContactsClient role={session.role} estado="prospecto" />;
}

import { ContactsClient } from "@/components/contacts/contacts-client";
import { featureOn } from "@/server/features";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const session = await requireSession();
  return <ContactsClient role={session.role} estado="cliente" health={featureOn("salud")} />;
}

import { notFound } from "next/navigation";
import { WhatsappMetaClient } from "@/components/settings/whatsapp-meta-client";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function WhatsappMetaSettingsPage() {
  const session = await requireSession();
  if (session.role !== "owner") notFound();
  return <WhatsappMetaClient />;
}

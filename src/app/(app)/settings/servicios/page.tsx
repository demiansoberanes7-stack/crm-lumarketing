import { notFound } from "next/navigation";
import { ServicesPanel } from "@/components/settings/services-panel";
import { getSessionOrNull } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";

export const dynamic = "force-dynamic";

export default async function ServicesSettingsPage() {
  const session = await getSessionOrNull();
  if (!session || session.role !== "owner" || !(await isInstanceOwner(session.userId))) notFound();
  return <ServicesPanel />;
}

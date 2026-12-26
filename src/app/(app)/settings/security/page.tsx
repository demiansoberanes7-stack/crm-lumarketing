import { notFound } from "next/navigation";
import { SecurityPanel } from "@/components/settings/security-panel";
import { getSessionOrNull } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";

export const dynamic = "force-dynamic";

export default async function SecuritySettingsPage() {
  const session = await getSessionOrNull();
  if (!session || session.role !== "owner" || !(await isInstanceOwner(session.userId))) notFound();
  return <SecurityPanel />;
}

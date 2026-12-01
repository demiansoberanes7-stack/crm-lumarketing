import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { InventorySettingsClient } from "@/components/settings/inventory-settings-client";

export const dynamic = "force-dynamic";

export default async function InventorySettingsPage() {
  const session = await requireSession();
  if (session.role !== "owner") redirect("/settings");
  return <div className="max-w-3xl"><InventorySettingsClient /></div>;
}

import { notFound } from "next/navigation";
import { SupplierCategoriesClient } from "@/components/settings/supplier-categories-client";
import { canManageTeam } from "@/lib/auth/team-roles";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function SupplierSettingsPage() {
  if (!canManageTeam((await requireSession()).role)) notFound();
  return <SupplierCategoriesClient />;
}

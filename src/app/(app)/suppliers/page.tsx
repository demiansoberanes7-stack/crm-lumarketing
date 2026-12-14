import { SuppliersClient } from "@/components/suppliers/suppliers-client";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function SuppliersPage() {
  const session = await requireSession();
  return <SuppliersClient canManageSuppliers={session.role === "owner" || session.role === "admin"} />;
}

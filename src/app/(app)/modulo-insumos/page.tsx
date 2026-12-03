import { requireSession } from "@/lib/auth/session";
import { ModuloInsumosClient } from "@/components/modulo-insumos/modulo-insumos-client";

export const dynamic = "force-dynamic";

export default async function ModuloInsumosPage() {
  await requireSession();
  return <ModuloInsumosClient />;
}

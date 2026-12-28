import { canManageTeam } from "@/lib/auth/team-roles";
import { requireSession } from "@/lib/auth/session";
import { ModuloInsumosClient } from "@/components/modulo-insumos/modulo-insumos-client";
import { ensureModuloInsumosSchema } from "@/server/modulo-insumos/schema";

export const dynamic = "force-dynamic";

export default async function ModuloInsumosPage() {
  const session = await requireSession();
  await ensureModuloInsumosSchema();
  return <ModuloInsumosClient canDeleteInstructions={canManageTeam(session.role)} />;
}

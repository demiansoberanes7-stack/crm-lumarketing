import "server-only";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { tienePermiso } from "@/server/permisos/policy";
import type { ModuleId } from "@/types/crm";

/** Exige una sesión válida y permiso de visualización para acceder a una página. */
export async function requirePageAccess(module: ModuleId): Promise<void> {
  const session = await requireSession();
  if (!tienePermiso(session, module, "view")) notFound();
}

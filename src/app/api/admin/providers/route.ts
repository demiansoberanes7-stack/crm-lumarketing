import { apiError, withOwner } from "@/lib/api";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { readMonitor } from "@/server/providers/monitor";

export const dynamic = "force-dynamic";

/** Cruza todos los negocios de la instancia: solo para quien la opera. Sin claves ni textos de clientes. */
export const GET = withOwner(async (session) => {
  if (!(await isInstanceOwner(session.userId))) return apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede ver el panel.");
  return Response.json(await readMonitor(), { headers: { "cache-control": "no-store" } });
});

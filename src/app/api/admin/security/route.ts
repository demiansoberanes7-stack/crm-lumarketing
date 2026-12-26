import { asc } from "drizzle-orm";
import { apiError, withOwner } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { runSecurityScan, securityOverview, SecurityScanError } from "@/server/security/scan";

export const dynamic = "force-dynamic";

const headers = { "cache-control": "no-store" };
const forbidden = () => apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede ver la seguridad.");

/** El historial es de la instalación: siempre el del negocio principal, aunque se visite otro. */
async function principal(): Promise<string> {
  const [first] = await getDb().select({ id: schema.organization.id }).from(schema.organization)
    .orderBy(asc(schema.organization.createdAt), asc(schema.organization.id)).limit(1);
  return first!.id;
}

export const GET = withOwner(async (session) => {
  if (!(await isInstanceOwner(session.userId))) return forbidden();
  return Response.json(await securityOverview(await principal()), { headers });
});

export const POST = withOwner(async (session) => {
  if (!(await isInstanceOwner(session.userId))) return forbidden();
  const id = await principal();
  try {
    await runSecurityScan(id);
  } catch (error) {
    if (error instanceof SecurityScanError) return apiError(502, "scan_failed", error.message);
    throw error;
  }
  return Response.json(await securityOverview(id), { headers });
});

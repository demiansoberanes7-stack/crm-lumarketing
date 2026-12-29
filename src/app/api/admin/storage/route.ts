import { z } from "zod";
import { apiError, parseBody, withOwner } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { indexAllFiles, shareDuplicates } from "@/server/files/registry";
import { storageReport } from "@/server/files/report";
import { flushTransfers } from "@/server/files/transfers";

export const dynamic = "force-dynamic";

const denied = () => apiError(403, "not_instance_owner", "Solo quien opera esta instancia puede ver el almacenamiento.");

export const GET = withOwner(async (session) => {
  if (!(await isInstanceOwner(session.userId))) return denied();
  await flushTransfers();
  return Response.json(await storageReport(), { headers: { "cache-control": "no-store" } });
});

/** `revisar` vuelve a recorrer el disco; `unir` hace que las copias idénticas de cada negocio ocupen una sola vez. Ninguna borra originales. */
export const POST = withOwner(async (session, req: Request) => {
  if (!(await isInstanceOwner(session.userId))) return denied();
  const body = await parseBody(req, z.object({ action: z.enum(["revisar", "unir"]) }));
  if (!body.ok) return body.response;
  await Promise.all([indexAllFiles(), flushTransfers()]);
  let shared = 0;
  let bytes = 0;
  if (body.data.action === "unir") {
    for (const { id } of await getDb().select({ id: schema.organization.id }).from(schema.organization)) {
      const result = await shareDuplicates(id);
      shared += result.shared;
      bytes += result.bytes;
    }
  }
  return Response.json({ shared, bytes, report: await storageReport() }, { headers: { "cache-control": "no-store" } });
});

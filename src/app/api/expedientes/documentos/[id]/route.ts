import { readFile, unlink } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { resolveMediaFile } from "@/server/media-path";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";

export const dynamic = "force-dynamic";

export const GET = withPermission("expedientes:access", async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await ensureExpedientesSchema();
  const { id } = await ctx.params;
  const rows = await getDb()
    .select()
    .from(schema.expedienteDocumento)
    .where(
      scoped(
        schema.expedienteDocumento.organizationId,
        session.organizationId,
        // El id ya viene saneado por la ruta; la comparación sigue pasando por scoped().
      )
    );
  const doc = rows.find((row) => row.id === id);
  if (!doc) return apiError(404, "not_found", "Documento no encontrado");
  const absolute = resolveMediaFile(session.organizationId, ...doc.storagePath.split("/"));
  if (!absolute) return apiError(422, "invalid_path", "Ruta inválida");
  let bytes: Buffer;
  try {
    bytes = await readFile(absolute);
  } catch {
    return apiError(404, "not_found", "El archivo ya no existe");
  }
  const safeName = doc.name.replace(/[^\w.\- ]/g, "_");
  const inline = new URL(req.url).searchParams.get("download") !== "1";
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${safeName}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
});

export const DELETE = withPermission("expedientes:access", async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await ensureExpedientesSchema();
  const { id } = await ctx.params;
  const db = getDb();
  const [doc] = await db.select({ storagePath: schema.expedienteDocumento.storagePath })
    .from(schema.expedienteDocumento)
    .where(scoped(schema.expedienteDocumento.organizationId, session.organizationId, eq(schema.expedienteDocumento.id, id)))
    .limit(1);
  if (!doc) return apiError(404, "not_found", "Documento no encontrado");
  const absolute = resolveMediaFile(session.organizationId, ...doc.storagePath.split("/"));
  if (!absolute) return apiError(422, "invalid_path", "Ruta inválida");
  await db.delete(schema.expedienteDocumento)
    .where(scoped(schema.expedienteDocumento.organizationId, session.organizationId, eq(schema.expedienteDocumento.id, id)));
  await unlink(absolute).catch(() => undefined);
  return Response.json({ ok: true });
});

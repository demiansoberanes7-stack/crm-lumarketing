import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  await ensureExpedientesSchema();
  const dossiers = await getDb()
    .select()
    .from(schema.expediente)
    .where(scoped(schema.expediente.organizationId, session.organizationId));
  return Response.json({ dossiers });
});

const createSchema = z.object({
  title: z.string().trim().min(1).max(255),
});

export const POST = withAuth(async (session, req: Request) => {
  await ensureExpedientesSchema();
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const id = newId("expediente");
  await getDb().insert(schema.expediente).values({
    id,
    organizationId: session.organizationId,
    title: body.data.title,
    status: "abierto",
    createdBy: session.userId,
  });
  return Response.json({ ok: true, id }, { status: 201 });
});

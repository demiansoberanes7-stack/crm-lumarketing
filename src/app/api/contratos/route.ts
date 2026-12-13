import { desc } from "drizzle-orm";
import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ensureReadSchema } from "@/server/read-schema";

export const dynamic = "force-dynamic";

const postSchema = z.object({
  title: z.string().trim().min(1).max(255),
  campos: z.record(z.string(), z.string().max(2000)).refine(
    (value) => Object.keys(value).length <= 60,
    "Demasiados campos en el contrato"
  ),
  contactId: z.string().max(255).nullable().optional(),
  template: z.string().max(80).default("corretaje"),
});

export const GET = withPermission("contratos:access", async (session) => {
  await ensureReadSchema();
  const rows = await getDb()
    .select()
    .from(schema.contractDocument)
    .where(scoped(schema.contractDocument.organizationId, session.organizationId))
    .orderBy(desc(schema.contractDocument.createdAt))
    .limit(100);
  return Response.json({
    contracts: rows.map((row) => ({
      id: row.id,
      contactId: row.contactId,
      title: row.title,
      template: row.template,
      campos: row.campos,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
  });
});

export const POST = withPermission("contratos:access", async (session, req: Request) => {
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  await ensureReadSchema();
  const id = newId("contractDocument");
  const now = new Date();
  await getDb().insert(schema.contractDocument).values({
    id,
    organizationId: session.organizationId,
    contactId: body.data.contactId ?? null,
    title: body.data.title,
    template: body.data.template,
    campos: body.data.campos,
    createdAt: now,
    updatedAt: now,
  });
  return Response.json({ contract: { id, title: body.data.title } }, { status: 201 });
});

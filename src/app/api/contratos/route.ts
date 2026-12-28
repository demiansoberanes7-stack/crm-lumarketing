import { notifySoon } from "@/server/notifications/events";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ensureReadSchema } from "@/server/read-schema";
import { canManageTeam } from "@/lib/auth/team-roles";
import { partyError } from "@/server/party";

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
    .select({ contract: schema.contractDocument })
    .from(schema.contractDocument)
    .leftJoin(schema.contact, and(
      eq(schema.contact.id, schema.contractDocument.contactId),
      eq(schema.contact.organizationId, session.organizationId)
    ))
    .where(scoped(
      schema.contractDocument.organizationId,
      session.organizationId,
      canManageTeam(session.role) ? undefined : eq(schema.contact.assignedUserId, session.userId)
    ))
    .orderBy(desc(schema.contractDocument.createdAt))
    .limit(100);
  return Response.json({
    contracts: rows.map(({ contract: row }) => ({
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
  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;
  await ensureReadSchema();
  if (!canManageTeam(session.role)) {
    if (!body.data.contactId) return apiError(403, "forbidden", "Vincula el contrato a uno de tus clientes asignados.");
    const [contact] = await getDb().select({ id: schema.contact.id }).from(schema.contact)
      .where(scoped(schema.contact.organizationId, session.organizationId, eq(schema.contact.id, body.data.contactId), eq(schema.contact.assignedUserId, session.userId)))
      .limit(1);
    if (!contact) return apiError(404, "not_found", "Cliente no encontrado o no asignado a ti.");
  }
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
  notifySoon(session.organizationId, "contract.created");
  return Response.json({ contract: { id, title: body.data.title } }, { status: 201 });
});

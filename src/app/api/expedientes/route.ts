import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";
import { validateProjectMember } from "@/server/projects/members";
import { balancesByExpediente } from "@/server/expedientes/balance";
import { getBranding } from "@/server/branding";
import { hasPermission } from "@/lib/auth/permissions";
import { contactExists } from "@/server/auth/advisor-scope";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

export const GET = withPermission("expedientes:access", async (session) => {
  await ensureExpedientesSchema();
  const rows = await getDb()
    .select({ dossier: schema.expediente, assignedUserName: schema.user.name, contactName: schema.contact.name })
    .from(schema.expediente)
    .leftJoin(schema.member, and(
      eq(schema.member.userId, schema.expediente.assignedUserId),
      eq(schema.member.organizationId, session.organizationId)
    ))
    .leftJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .leftJoin(schema.contact, and(eq(schema.contact.id, schema.expediente.contactId), eq(schema.contact.organizationId, session.organizationId)))
    .where(scoped(
      schema.expediente.organizationId,
      session.organizationId,
      canManageTeam(session.role) ? undefined : eq(schema.expediente.assignedUserId, session.userId)
    ));
  // La ganancia es dato de Contabilidad: al asesor no le viaja ni en el listado.
  const canSeeBalance = hasPermission(session.role, "finances:access");
  const balances = canSeeBalance
    ? await balancesByExpediente(session.organizationId, rows.map((row) => row.dossier))
    : null;
  const dossiers = rows.map(({ dossier: { expectedGainCents: _gain, ...dossier }, assignedUserName, contactName }) => ({
    ...dossier,
    assignedUserName,
    contactName,
    ...(balances ? { utilidadCents: balances.get(dossier.id)?.utilidadCents ?? null } : {}),
  }));
  return Response.json({
    dossiers,
    canSeeBalance,
    ...(canSeeBalance ? { currency: (await getBranding(session.organizationId)).currency } : {}),
  });
});

const createSchema = z.object({
  title: z.string().trim().min(1).max(255),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
  contactId: z.string().min(1).max(255).nullable().optional(),
});

export const POST = withPermission("expedientes:access", async (session, req: Request) => {
  await ensureExpedientesSchema();
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  try {
    await validateProjectMember(session.organizationId, body.data.assignedUserId);
  } catch {
    return apiError(422, "invalid_assignee", "El responsable debe pertenecer a este equipo.");
  }
  if (body.data.contactId && !(await contactExists(session, body.data.contactId))) return apiError(422, "invalid_contact", "Elige un cliente de tu lista.");
  const id = newId("expediente");
  await getDb().insert(schema.expediente).values({
    id,
    organizationId: session.organizationId,
    title: body.data.title,
    status: "abierto",
    contactId: body.data.contactId ?? null,
    createdBy: session.userId,
    assignedUserId: canManageTeam(session.role) ? body.data.assignedUserId ?? null : session.userId,
  });
  return Response.json({ ok: true, id }, { status: 201 });
});

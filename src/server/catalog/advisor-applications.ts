import { and, desc, eq, sql } from "drizzle-orm";
import type { AdvisorApplicationDto, AdvisorApplicationInput } from "@/lib/advisor-application";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { recordEvent } from "@/server/notifications/events";

/** Tope de pendientes: si nadie las revisa, un extraño no puede llenar la base. */
const MAX_PENDING = 200;
const A = schema.advisorApplication;

/** Guarda la solicitud y avisa a administración. No crea ninguna cuenta: eso lo decide una persona. */
export async function applyAsAdvisor(organizationId: string, input: AdvisorApplicationInput): Promise<"ok" | "full"> {
  const db = getDb();
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(A).where(scoped(A.organizationId, organizationId, eq(A.status, "pendiente")));
  if (n >= MAX_PENDING) return "full";
  const id = newId("advisorApplication");
  // La misma `requestId` no se guarda dos veces: reintentar con mala señal no la duplica.
  const [saved] = await db.insert(A).values({
    id, organizationId, requestId: input.requestId, name: input.name, phone: input.phone, email: input.email,
    zone: input.zone || null, experience: input.experience || null, message: input.message || null,
  }).onConflictDoNothing().returning({ id: A.id });
  if (saved) await recordEvent({ organizationId, type: "advisor.applied", subject: { type: "advisor_application", id }, actorUserId: null, dedupeKey: `asesor:${id}` });
  return "ok";
}

export async function pendingApplications(organizationId: string): Promise<AdvisorApplicationDto[]> {
  const rows = await getDb().select().from(A).where(scoped(A.organizationId, organizationId, eq(A.status, "pendiente"))).orderBy(desc(A.createdAt), desc(A.id)).limit(MAX_PENDING);
  return rows.map(({ id, name, phone, email, zone, experience, message, createdAt }) => ({ id, name, phone, email, zone, experience, message, createdAt: createdAt.toISOString() }));
}

/** Falso si no existe o alguien ya la resolvió. */
export async function resolveApplication(organizationId: string, id: string, status: "aceptada" | "descartada", userId: string): Promise<boolean> {
  const rows = await getDb().update(A).set({ status, reviewedBy: userId, reviewedAt: new Date() })
    .where(scoped(A.organizationId, organizationId, and(eq(A.id, id), eq(A.status, "pendiente")))).returning({ id: A.id });
  return rows.length > 0;
}

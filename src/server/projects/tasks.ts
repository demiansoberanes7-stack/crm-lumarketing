import { recordEvent } from "@/server/notifications/events";
import { mine } from "@/server/auth/advisor-scope";
import { and, desc, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { currentActorUserId } from "@/server/diagnostics/context";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { createTaskSchema, updateTaskSchema } from "@/lib/project-contract";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { partyName } from "@/server/party";
import { validateProjectMember } from "./members";
import { validateTaskStep } from "./service";
import { ProjectError } from "./errors";
import { pendingDependencies } from "./control";
import { featureOn } from "@/server/features";
import { syncTaskById, taskEventRefFor, removeTaskEvent } from "@/server/agenda/tasks-sync";
import { ensureReadSchema } from "@/server/read-schema";
import { ensureTaskWriteSchema } from "@/server/tasks/write-schema";

export async function listAllTasks(organizationId: string, filters: { projectId?: string; assigneeId?: string; estado?: string; includeArchived?: boolean } = {}) {
  await ensureReadSchema();
  const conditions = [scoped(schema.projectTask.organizationId, organizationId)];
  if (filters.projectId) conditions.push(eq(schema.projectTask.projectId, filters.projectId));
  if (filters.assigneeId) conditions.push(eq(schema.projectTask.assigneeId, filters.assigneeId));
  if (filters.estado) conditions.push(eq(schema.projectTask.estado, filters.estado));
  if (!filters.includeArchived) conditions.push(isNull(schema.projectTask.archivedAt));
  return getDb().select({ ...getTableColumns(schema.projectTask), projectName: schema.project.name, assigneeName: schema.user.name, contactName: partyName() })
    .from(schema.projectTask).leftJoin(schema.project, eq(schema.project.id, schema.projectTask.projectId))
    .leftJoin(schema.user, eq(schema.user.id, schema.projectTask.assigneeId))
    .leftJoin(schema.contact, and(eq(schema.contact.id, schema.projectTask.contactId), eq(schema.contact.organizationId, organizationId)))
    .leftJoin(schema.supplier, and(eq(schema.supplier.id, schema.projectTask.supplierId), eq(schema.supplier.organizationId, organizationId)))
    .where(and(...conditions)).orderBy(desc(schema.projectTask.createdAt));
}

/** Totales compactos para los indicadores persistentes de Trabajo. */
export async function getProjectTaskCounts(organizationId: string, advisorId: string | null = null) {
  await ensureReadSchema();
  const rows = await getDb()
    .select({
      projectId: schema.projectTask.projectId,
      projectName: schema.project.name,
      total: sql<number>`count(*)::int`,
      pending: sql<number>`count(*) filter (where ${schema.projectTask.estado} <> 'terminado')::int`,
    })
    .from(schema.projectTask)
    .innerJoin(schema.project, eq(schema.project.id, schema.projectTask.projectId))
    .where(and(
      scoped(schema.projectTask.organizationId, organizationId),
      eq(schema.project.organizationId, organizationId),
      isNull(schema.projectTask.archivedAt),
      isNull(schema.project.archivedAt),
      advisorId ? mine.task(advisorId) : undefined,
    ))
    .groupBy(schema.projectTask.projectId, schema.project.name);

  const pending = rows.reduce((total, row) => total + Number(row.pending), 0);
  return {
    total: rows.reduce((total, row) => total + Number(row.total), 0),
    pending,
    completed: rows.reduce((total, row) => total + Number(row.total) - Number(row.pending), 0),
    projectsWithPending: rows.filter((row) => Number(row.pending) > 0).length,
    projects: rows.map((row) => ({
      projectId: row.projectId,
      projectName: row.projectName,
      total: Number(row.total),
      pending: Number(row.pending),
      completed: Number(row.total) - Number(row.pending),
    })),
  };
}

export async function createStandaloneTask(
  organizationId: string,
  input: z.infer<typeof createTaskSchema>
) {
  await ensureReadSchema();
  await ensureTaskWriteSchema();
  await validateProjectMember(organizationId, input.assigneeId);
  const id = newId("projectTask");
  const now = new Date();
  await getDb().insert(schema.projectTask).values({
    id,
    organizationId,
    projectId: null,
    title: input.title,
    description: input.description ?? null,
    assigneeId: input.assigneeId ?? null,
    contactId: input.contactId ?? null,
    supplierId: input.contactId ? null : input.supplierId ?? null,
    priority: input.prioridad ?? null,
    estado: input.estado ?? "pendiente",
    dueDate: input.dueDate ? new Date(input.dueDate) : null,
    startAt: input.startAt ? new Date(input.startAt) : null,
    endAt: input.endAt ? new Date(input.endAt) : null,
    createdAt: now,
    updatedAt: now,
  });
  if (input.assigneeId) void recordEvent({ organizationId, type: "task.assigned", subject: { type: "task", id } });
  return id;
}

/** Mover una fecha que ya existía es reagendar; ponerla por primera vez, no. En `set`, la columna es el valor anterior. */
function rescheduled(dueDate: string | null | undefined, endAt: string | null | undefined) {
  const { projectTask: t } = schema;
  const moved = [
    ...(dueDate ? [sql`${t.dueDate} <> ${new Date(dueDate).toISOString()}::timestamp`] : []),
    ...(endAt ? [sql`${t.endAt} <> ${new Date(endAt).toISOString()}::timestamp`] : []),
  ];
  if (!moved.length) return {};
  const any = sql`coalesce(${sql.join(moved, sql` or `)}, false)`;
  return {
    rescheduledAt: sql`case when ${any} then now() at time zone 'UTC' else ${t.rescheduledAt} end`,
    rescheduleCount: sql`${t.rescheduleCount} + case when ${any} then 1 else 0 end`,
  };
}

export async function updateTask(organizationId: string, projectId: string | null, taskId: string, input: z.infer<typeof updateTaskSchema>, /** Se cierra sin haberse terminado. */ outcome?: "concluida" | "no_realizada") {
  await ensureReadSchema();
  await ensureTaskWriteSchema();
  if (projectId && input.stepKey !== undefined) await validateTaskStep(organizationId, projectId, input.stepKey);
  await validateProjectMember(organizationId, input.assigneeId);
  if (input.title !== undefined || input.description !== undefined) {
    const [saved] = await getDb().select({ title: schema.projectTask.title, description: schema.projectTask.description }).from(schema.projectTask)
      .where(scoped(schema.projectTask.organizationId, organizationId, eq(schema.projectTask.id, taskId))).limit(1);
    const tooLong = textOverLimit([
      { label: "El título", value: input.title, max: PDF_TEXT_LIMITS.taskTitle, previous: saved?.title },
      { label: "La descripción", value: input.description, max: PDF_TEXT_LIMITS.taskDescription, previous: saved?.description },
    ]);
    if (tooLong) throw new ProjectError(422, tooLong);
  }
  const { estado } = input;
  if (estado === "terminado" && !input.ignoreBlocked && featureOn("proyectos")) {
    const waiting = await pendingDependencies(organizationId, taskId);
    if (waiting.length) throw new ProjectError(409, `Antes hay que terminar: ${waiting.slice(0, 3).join(", ")}${waiting.length > 3 ? ` y ${waiting.length - 3} más` : ""}.`);
  }
  const [before] = input.assigneeId
    ? await getDb().select({ assigneeId: schema.projectTask.assigneeId }).from(schema.projectTask)
        .where(scoped(schema.projectTask.organizationId, organizationId, eq(schema.projectTask.id, taskId))).limit(1)
    : [];
  const { prioridad, dueDate, startAt, endAt, archived, ignoreBlocked: _ignored, ...fields } = input;
  const [task] = await getDb().update(schema.projectTask).set({
    ...fields,
    // Contacto y proveedor se excluyen: elegir uno suelta al otro.
    ...(fields.contactId ? { supplierId: null } : fields.supplierId ? { contactId: null } : {}),
    priority: prioridad,
    archivedAt: archived === undefined ? undefined : archived ? new Date() : null,
    dueDate: dueDate === undefined ? undefined : dueDate === null ? null : new Date(dueDate),
    startAt: startAt === undefined ? undefined : startAt === null ? null : new Date(startAt),
    endAt: endAt === undefined ? undefined : endAt === null ? null : new Date(endAt),
    ...(outcome || estado !== undefined || archived !== undefined ? {
      outcome: outcome ?? null,
      resolvedAt: outcome || estado === "terminado" ? new Date() : archived ? undefined : null,
      resolvedBy: outcome || estado === "terminado" ? currentActorUserId() ?? null : archived ? undefined : null,
    } : {}),
    ...rescheduled(dueDate, endAt),
    updatedAt: new Date(),
  }).where(scoped(schema.projectTask.organizationId, organizationId, ...(projectId ? [eq(schema.projectTask.projectId, projectId)] : []), eq(schema.projectTask.id, taskId))).returning();
  if (!task) throw new ProjectError(404, "Tarea no encontrada en este proyecto");
  await syncTaskById(organizationId, taskId);
  if (before && before.assigneeId !== task.assigneeId) {
    void recordEvent({ organizationId, type: "task.assigned", subject: { type: "task", id: taskId } });
  }
  return task;
}

export async function deleteTask(organizationId: string, projectId: string | null, taskId: string) {
  const ref = await taskEventRefFor(organizationId, taskId);
  const deleted = await getDb().delete(schema.projectTask)
    .where(scoped(schema.projectTask.organizationId, organizationId, ...(projectId ? [eq(schema.projectTask.projectId, projectId)] : []), eq(schema.projectTask.id, taskId))).returning({ id: schema.projectTask.id });
  if (!deleted.length) throw new ProjectError(404, "Tarea no encontrada en este proyecto");
  // El calendario es el del responsable de la tarea, que es lo que acaba de
  // leer `taskEventRefFor` antes de que la fila dejara de existir.
  await removeTaskEvent(organizationId, ref?.eventId, ref?.userId ?? null);
}

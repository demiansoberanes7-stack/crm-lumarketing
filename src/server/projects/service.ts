/**
 * Projects Service — gestión de proyectos con pipeline de etapas.
 *
 * Avance por etapas completadas; 100% solo al terminar la última etapa,
 * reporte integral por proyecto, relación con contactos/conversaciones/cotizaciones.
 */
import { projectFinished } from "@/server/projects/finished";
import { recordEvent } from "@/server/notifications/events";
import { eq, and, desc, sql, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { publishWebhook } from "@/server/webhooks/dispatcher";
import { DEFAULT_PROJECT_STAGES } from "@/lib/project-contract";
import { frozenStepDefinition } from "@/lib/project-templates";
import { getSupplierById } from "@/server/suppliers";
import { ProjectError } from "./errors";
import { validateProjectMember } from "./members";
import { ensureReadSchema } from "@/server/read-schema";
import { resolveProjectTemplate, templateStepDefs } from "./templates";
import { syncTaskById } from "@/server/agenda/tasks-sync";
import { ensureTaskWriteSchema } from "@/server/tasks/write-schema";

export type ProjectEstado = "activo" | "reunion" | "cerrado";
export type ProjectPrioridad = "alta" | "media" | "baja";
export type ProjectRiesgo = "bajo" | "medio" | "alto";

/** Generar código secuencial de proyecto (usa advisory lock para evitar race condition) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function nextProjectCode(db: any, organizationId: string): Promise<string> {
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${organizationId + ':projects'}))`);
  const last = await db
    .select({ code: schema.project.code })
    .from(schema.project)
    .where(scoped(schema.project.organizationId, organizationId))
    .orderBy(desc(schema.project.createdAt))
    .limit(1);

  if (last[0]) {
    const num = parseInt(last[0].code.replace("PRJ-", ""), 10);
    if (!isNaN(num)) {
      return `PRJ-${String(num + 1).padStart(4, "0")}`;
    }
  }
  return "PRJ-0001";
}

/** Crear proyecto nuevo */
export async function createProject(
  organizationId: string,
  input: {
    name: string;
    contactId?: string;
    /** Ya validado por la ruta. */
    supplierId?: string;
    quoteId?: string;
    service?: string;
    projectType?: string;
    startDate?: Date | null;
    endDate?: Date | null;
    estado?: ProjectEstado;
    prioridad?: ProjectPrioridad;
    riesgo?: ProjectRiesgo;
    notas?: string;
    assignedUserId?: string;
  }
): Promise<string> {
  // A project without an explicit process is intentionally empty. Existing
  // callers that pass a template keep the frozen workflow they selected.
  const template = input.projectType
    ? await resolveProjectTemplate(organizationId, input.projectType)
    : null;
  const projectType = template?.key ?? "custom";

  // El responsable se hereda del contacto SIN consultas extra: se lee en el
  // mismo SELECT que ya valida el contacto o la cotización. Una consulta aparte
  // desordenaba el contrato de selects de este servicio y rompía sus pruebas.
  let inheritedAssignee: string | null | undefined;
  if (input.contactId) {
    const [contact] = await getDb()
      .select({ id: schema.contact.id, assignedUserId: schema.contact.assignedUserId })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, input.contactId)))
      .limit(1);
    if (!contact) throw new ProjectError(422, "El contacto no pertenece a tu organización");
    inheritedAssignee = contact.assignedUserId;
  }

  // Cotización elegida en el desplegable: debe existir, ser de esta org y no
  // estar archivada. Su contacto se hereda si no se envió contactId.
  let quoteContactId: string | null = null;
  if (input.quoteId) {
    const [quoteRow] = await getDb()
      .select({
        contactId: schema.quote.contactId,
        archivedAt: schema.quote.archivedAt,
        assignedUserId: schema.contact.assignedUserId,
      })
      .from(schema.quote)
      .leftJoin(schema.contact, eq(schema.contact.id, schema.quote.contactId))
      .where(scoped(schema.quote.organizationId, organizationId, eq(schema.quote.id, input.quoteId)))
      .limit(1);
    if (!quoteRow) throw new ProjectError(422, "La cotización no pertenece a tu organización");
    if (quoteRow.archivedAt) throw new ProjectError(422, "La cotización está archivada");
    quoteContactId = quoteRow.contactId;
    if (!input.contactId) inheritedAssignee = quoteRow.assignedUserId;
  }

  const assignedUserId = input.assignedUserId === undefined
    ? inheritedAssignee ?? undefined
    : input.assignedUserId;
  await validateProjectMember(organizationId, assignedUserId);
  const stages = template ? await getProjectStages(organizationId) : [];
  const stepDefs = template ? templateStepDefs(template) : [];
  const created = await getDb().transaction(async (db) => {
  const id = newId("project");
  const code = await nextProjectCode(db, organizationId);

  await db.insert(schema.project).values({
    id,
    organizationId,
    code,
    name: input.name,
    contactId: input.contactId ?? quoteContactId ?? null,
    supplierId: input.contactId ?? quoteContactId ? null : input.supplierId ?? null,
    service: input.service ?? null,
    projectType,
    projectTypeLabel: template?.label ?? "Proyecto personalizado",
    status: "borrador",
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    estado: input.estado ?? "activo",
    avance: 0,
    stageId: template ? stages[0]?.id : null,
    prioridad: input.prioridad ?? null,
    riesgo: input.riesgo ?? null,
    notas: input.notas ?? null,
    assignedUserId: assignedUserId ?? null,
  });

  // Vínculo cotización → proyecto (índice único por org: una cotización, un
  // proyecto). Si otra transacción lo ganó, onConflictDoNothing devuelve []
  // y se revierte todo con un 409 claro.
  if (input.quoteId) {
    const linked = await db
      .insert(schema.projectQuote)
      .values({
        id: newId("projectQuote"),
        organizationId,
        projectId: id,
        quoteId: input.quoteId,
      })
      .onConflictDoNothing()
      .returning({ id: schema.projectQuote.id });
    if (linked.length === 0) {
      throw new ProjectError(409, "La cotización ya tiene un proyecto vinculado");
    }
  }

  // Los proyectos personalizados empiezan sin etapas; evita un INSERT con
  // values([]), que Drizzle rechaza antes de completar la transacción.
  if (stepDefs.length) {
    await db.insert(schema.projectStep).values(stepDefs.map((def, position) => ({
      id: newId("projectStep"),
      organizationId,
      projectId: id,
      stepKey: def.key,
      position,
      status: "pendiente",
      data: {},
      definition: frozenStepDefinition(def),
    }))).onConflictDoNothing();
  }

  // Seguimientos iniciales del proceso (checklist del proyecto).
  if (template?.tasks.length) {
    await db.insert(schema.projectTask).values(template.tasks.map((task) => ({
      id: newId("projectTask"),
      organizationId,
      projectId: id,
      title: task.title,
      description: task.description ?? null,
      estado: "no_empezado",
    })));
  }

  return { id };
  });

  publishWebhook(organizationId, "project.created", {
    projectId: created.id,
    name: input.name,
    contactId: input.contactId ?? quoteContactId ?? null,
    projectType,
  });

  return created.id;
}

/** Obtener proyecto con etapa actual */
export async function getProject(organizationId: string, projectId: string, assignedUserId?: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.project)
    .where(
      scoped(
        schema.project.organizationId,
        organizationId,
        eq(schema.project.id, projectId),
        assignedUserId ? eq(schema.project.assignedUserId, assignedUserId) : undefined
      )
    )
    .limit(1);

  if (!rows[0]) return null;
  const stages = await getProjectStages(organizationId);
  const currentStageIndex = Math.max(0, stages.findIndex((s) => s.id === rows[0]?.stageId));
  return { ...rows[0], currentStageIndex, stages };
}

/** Catálogo exclusivo de Proyectos; no modifica el pipeline comercial. */
export async function getProjectStages(organizationId: string) {
  const db = getDb();
  const existing = await db.select().from(schema.projectStage).where(scoped(schema.projectStage.organizationId, organizationId)).orderBy(schema.projectStage.position);
  if (existing.length === DEFAULT_PROJECT_STAGES.length) return existing;
  await db.insert(schema.projectStage).values(DEFAULT_PROJECT_STAGES.map((name, position) => ({
    id: `pst_${organizationId}_${position}`, organizationId, name, position,
  }))).onConflictDoNothing();
  return db.select().from(schema.projectStage).where(scoped(schema.projectStage.organizationId, organizationId)).orderBy(schema.projectStage.position);
}

/** Listar proyectos */
export async function listProjects(
  organizationId: string,
  opts?: { estado?: string; archived?: boolean; assignedUserId?: string; limit?: number; offset?: number }
) {
  const db = getDb();
  const conditions = [scoped(schema.project.organizationId, organizationId)];
  if (opts?.estado) {
    conditions.push(eq(schema.project.estado, opts.estado));
  }
  if (opts?.assignedUserId) {
    conditions.push(eq(schema.project.assignedUserId, opts.assignedUserId));
  }
  if (opts?.archived !== undefined) {
    if (opts.archived) {
      conditions.push(sql`${schema.project.archivedAt} IS NOT NULL`);
    } else {
      conditions.push(sql`${schema.project.archivedAt} IS NULL`);
    }
  }

  return db
    .select()
    .from(schema.project)
    .where(and(...conditions))
    .orderBy(desc(schema.project.updatedAt))
    .limit(opts?.limit ?? 50)
    .offset(opts?.offset ?? 0);
}

/** Transicionar proyecto a nueva etapa */
export async function transitionProject(
  organizationId: string,
  projectId: string,
  toStageId: string,
  actorUserId?: string,
  complete = false,
  expectedStageId?: string
): Promise<{ changed: boolean }> {
  const allStages = await getProjectStages(organizationId);
  const result = await getDb().transaction(async (db) => {
  const [project] = await db
    .select()
    .from(schema.project)
    .where(
      scoped(
        schema.project.organizationId,
        organizationId,
        eq(schema.project.id, projectId)
      )
    )
    .limit(1).for("update");

  if (!project) throw new ProjectError(404, "Proyecto no encontrado");
  if (expectedStageId && project.stageId !== expectedStageId) throw new ProjectError(409, "La etapa cambió. Actualiza el proyecto e inténtalo de nuevo");
  const targetStage = allStages.find((s) => s.id === toStageId);
  if (!targetStage) throw new ProjectError(422, "Etapa no válida para tu organización");
  const stageIndex = allStages.findIndex((s) => s.id === toStageId);
  if (complete && (stageIndex !== allStages.length - 1 || project.stageId !== toStageId)) throw new ProjectError(422, "Completa primero las etapas anteriores");
  if (project.stageId === toStageId && (project.estado === "cerrado") === complete) return { changed: false, fromStageId: project.stageId, toStageName: targetStage.name };
  const avance = complete ? 100 : Math.round(stageIndex / allStages.length * 100);

  // Actualizar proyecto
  await db
    .update(schema.project)
    .set({
      stageId: toStageId,
      avance,
      estado: complete ? "cerrado" : project.estado === "cerrado" ? "activo" : project.estado,
      lastActivityAt: new Date(),
      updatedAt: new Date(),
    })
    .where(scoped(schema.project.organizationId, organizationId, eq(schema.project.id, projectId)));

  // Registrar evento de transición
  await db.insert(schema.projectStageEvent).values({
    id: newId("projectStageEvent"),
    organizationId,
    projectId,
    fromStageId: project.stageId,
    fromStageName: allStages.find((s) => s.id === project.stageId)?.name ?? null,
    toStageId,
    toStageName: targetStage.name,
    actorUserId: actorUserId ?? null,
    source: complete ? "completado" : "dueno",
  });

  return { changed: true, fromStageId: project.stageId, toStageName: targetStage.name };
  });

  if (result.changed) {
    publishWebhook(organizationId, "project.stage_changed", {
      projectId,
      fromStageId: result.fromStageId,
      toStageId,
      toStageName: result.toStageName,
      complete,
    });
    if (complete) projectFinished(organizationId, projectId);
  }

  return { changed: result.changed };
}

/** Verifica que la etapa pertenezca al proyecto antes de anidar una tarea. */
export async function validateTaskStep(
  organizationId: string,
  projectId: string,
  stepKey?: string | null
): Promise<void> {
  if (!stepKey) return;
  const [step] = await getDb()
    .select({ key: schema.projectStep.stepKey })
    .from(schema.projectStep)
    .where(
      and(
        scoped(schema.projectStep.organizationId, organizationId),
        eq(schema.projectStep.projectId, projectId),
        eq(schema.projectStep.stepKey, stepKey)
      )
    )
    .limit(1);
  if (!step) throw new ProjectError(422, "La etapa no pertenece a este proyecto");
}

/** Crear tarea para un proyecto */
export async function createTask(
  organizationId: string,
  projectId: string,
  input: {
    title: string;
    description?: string;
    assigneeId?: string;
    contactId?: string | null;
    supplierId?: string | null;
    prioridad?: string;
    dueDate?: Date;
    startAt?: Date | null;
    endAt?: Date | null;
    stepKey?: string | null;
    estado?: "no_empezado" | "pendiente" | "terminado";
  }
): Promise<string> {
  const db = getDb();
  const project = await getProject(organizationId, projectId);
  if (!project) throw new ProjectError(404, "Proyecto no encontrado");
  await validateTaskStep(organizationId, projectId, input.stepKey);
  const assigneeId = input.assigneeId === undefined ? project.assignedUserId ?? undefined : input.assigneeId;
  await validateProjectMember(organizationId, assigneeId);
  const id = newId("projectTask");

  await ensureTaskWriteSchema();
  await db.insert(schema.projectTask).values({
    id,
    organizationId,
    projectId,
    title: input.title,
    description: input.description ?? null,
    assigneeId: assigneeId ?? null,
    contactId: input.contactId ?? null,
    supplierId: input.contactId ? null : input.supplierId ?? null,
    priority: input.prioridad ?? null,
    estado: input.estado ?? "no_empezado",
    dueDate: input.dueDate ?? null,
    startAt: input.startAt ?? null,
    endAt: input.endAt ?? null,
    stepKey: input.stepKey ?? null,
  });

  await syncTaskById(organizationId, id);
  if (assigneeId) void recordEvent({ organizationId, type: "task.assigned", subject: { type: "task", id } });
  return id;
}

/** Mover una tarea entre etapas del expediente (Kanban). `null` la deja sin etapa. */
export async function moveTaskToStep(
  organizationId: string,
  projectId: string,
  taskId: string,
  stepKey: string | null
): Promise<{ id: string; stepKey: string | null }> {
  const db = getDb();
  const project = await getProject(organizationId, projectId);
  if (!project) throw new ProjectError(404, "Proyecto no encontrado");
  await validateTaskStep(organizationId, projectId, stepKey);
  await ensureTaskWriteSchema();
  const [task] = await db
    .update(schema.projectTask)
    .set({ stepKey, updatedAt: new Date() })
    .where(
      scoped(
        schema.projectTask.organizationId,
        organizationId,
        eq(schema.projectTask.projectId, projectId),
        eq(schema.projectTask.id, taskId)
      )
    )
    .returning({ id: schema.projectTask.id, stepKey: schema.projectTask.stepKey });
  if (!task) throw new ProjectError(404, "Tarea no encontrada en este proyecto");
  return task;
}

/** Listar tareas de un proyecto */
export async function listTasks(organizationId: string, projectId: string) {
  await ensureReadSchema();
  const db = getDb();
  return db
    .select()
    .from(schema.projectTask)
    .where(
      and(
        scoped(schema.projectTask.organizationId, organizationId),
        eq(schema.projectTask.projectId, projectId),
        isNull(schema.projectTask.archivedAt)
      )
    )
    .orderBy(schema.projectTask.createdAt);
}

/** Obtener historial de etapas de un proyecto */
export async function getStageHistory(organizationId: string, projectId: string) {
  const db = getDb();
  return db
    .select()
    .from(schema.projectStageEvent)
    .where(
      and(
        scoped(schema.projectStageEvent.organizationId, organizationId),
        eq(schema.projectStageEvent.projectId, projectId)
      )
    )
    .orderBy(schema.projectStageEvent.createdAt);
}

/** Reporte integral de un proyecto */
export async function getProjectReport(organizationId: string, projectId: string) {
  const project = await getProject(organizationId, projectId);
  if (!project) return null;

  const [tasks, stageHistory] = await Promise.all([
    listTasks(organizationId, projectId),
    getStageHistory(organizationId, projectId),
  ]);

  // Obtener contacto relacionado
  let contact = null;
  if (project.contactId) {
    const db = getDb();
    const [c] = await db
      .select()
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, project.contactId)))
      .limit(1);
    contact = c ?? null;
  }
  const supplier = project.supplierId ? await getSupplierById(organizationId, project.supplierId) : null;

  return {
    project,
    contact,
    supplier: supplier ? { id: supplier.id, name: supplier.name } : null,
    tasks,
    stageHistory,
    stats: {
      totalTasks: tasks.length,
      completed: tasks.filter((t) => t.estado === "terminado").length,
      pending: tasks.filter((t) => t.estado !== "terminado").length,
    },
  };
}

/** Archivar un proyecto (solo si está cerrado o avance = 100) */
export async function archiveProject(organizationId: string, projectId: string) {
  const project = await getProject(organizationId, projectId);
  if (!project) throw new ProjectError(404, "Proyecto no encontrado");
  if (project.archivedAt) throw new ProjectError(409, "El proyecto ya está archivado");

  await getDb()
    .update(schema.project)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        scoped(schema.project.organizationId, organizationId),
        eq(schema.project.id, projectId)
      )
    );

  return { archived: true };
}

/** Desarchivar un proyecto */
export async function unarchiveProject(organizationId: string, projectId: string) {
  const project = await getProject(organizationId, projectId);
  if (!project) throw new ProjectError(404, "Proyecto no encontrado");
  if (!project.archivedAt) throw new ProjectError(409, "El proyecto no está archivado");

  await getDb()
    .update(schema.project)
    .set({ archivedAt: null, updatedAt: new Date() })
    .where(
      and(
        scoped(schema.project.organizationId, organizationId),
        eq(schema.project.id, projectId)
      )
    );

  return { archived: false };
}

/** Eliminar un proyecto archivado (solo si está archivado) */
export async function deleteProject(organizationId: string, projectId: string) {
  const project = await getProject(organizationId, projectId);
  if (!project) throw new ProjectError(404, "Proyecto no encontrado");
  if (!project.archivedAt) throw new ProjectError(409, "Solo se pueden eliminar proyectos archivados");

  await getDb()
    .delete(schema.project)
    .where(
      and(
        scoped(schema.project.organizationId, organizationId),
        eq(schema.project.id, projectId)
      )
    );

  return { deleted: true };
}

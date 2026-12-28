import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import { notifySoon } from "@/server/notifications/events";
import { ProjectError } from "./errors";
import { listProjectSteps } from "./steps";

const { project, projectClientNote, projectShare, projectTask } = schema;

/** Lo más que un proyecto recibe en un día: frena a quien quiera llenarlo de notas. */
const MAX_NOTES_PER_DAY = 30;

/* Igual que en las entregas, la liga se calcula y no se guarda. La versión va en la firma: al subirla, la liga anterior deja de servir. */
const sign = (projectId: string, version: number) => createHmac("sha256", getEnv().BETTER_AUTH_SECRET).update(`avance:${projectId}:${version}`).digest("base64url").slice(0, 32);
export const progressToken = (projectId: string, version: number) => `${projectId}.${sign(projectId, version)}`;
export function progressTokenMatches(token: string, projectId: string, version: number): boolean {
  const expected = Buffer.from(progressToken(projectId, version));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const notesOf = (organizationId: string, projectId: string) => getDb()
  .select({ id: projectClientNote.id, name: projectClientNote.name, body: projectClientNote.body, createdAt: projectClientNote.createdAt })
  .from(projectClientNote).where(scoped(projectClientNote.organizationId, organizationId, eq(projectClientNote.projectId, projectId)))
  .orderBy(desc(projectClientNote.createdAt));

/** Lo que ve el equipo: la liga vigente, si está encendida, y las notas del cliente. */
export async function shareOf(organizationId: string, projectId: string) {
  const [[row], notes] = await Promise.all([
    getDb().select().from(projectShare).where(scoped(projectShare.organizationId, organizationId, eq(projectShare.projectId, projectId))).limit(1),
    notesOf(organizationId, projectId),
  ]);
  return {
    url: row?.active ? new URL(`/avance/${progressToken(projectId, row.version)}`, getEnv().APP_BASE_URL).toString() : null,
    showTasks: row?.showTasks ?? false,
    notes,
  };
}

export async function setShare(organizationId: string, projectId: string, userId: string, active: boolean): Promise<void> {
  const db = getDb();
  const now = new Date();
  if (!active) {
    await db.update(projectShare).set({ active: false, updatedAt: now }).where(scoped(projectShare.organizationId, organizationId, eq(projectShare.projectId, projectId)));
    return;
  }
  // Solo cambia de liga si estaba apagada: tocar dos veces no invalida la que ya se mandó.
  await db.insert(projectShare).values({ projectId, organizationId, createdBy: userId, updatedAt: now })
    .onConflictDoUpdate({ target: projectShare.projectId, set: { active: true, version: sql`${projectShare.version} + 1`, updatedAt: now }, setWhere: eq(projectShare.active, false) });
}

export async function setShareTasks(organizationId: string, projectId: string, showTasks: boolean): Promise<void> {
  await getDb().update(projectShare).set({ showTasks, updatedAt: new Date() }).where(scoped(projectShare.organizationId, organizationId, eq(projectShare.projectId, projectId)));
}

export async function removeClientNote(organizationId: string, projectId: string, id: string): Promise<void> {
  const removed = await getDb().delete(projectClientNote).where(scoped(projectClientNote.organizationId, organizationId, and(eq(projectClientNote.id, id), eq(projectClientNote.projectId, projectId)))).returning({ id: projectClientNote.id });
  if (!removed.length) throw new ProjectError(404, "Esa nota ya no existe. Actualiza la pantalla.");
}

/** El proyecto de una liga vigente. Apagada, alterada o de un proyecto archivado: nada. */
export async function sharedProject(token: string) {
  const [projectId = ""] = token.split(".");
  if (!projectId) return null;
  const [row] = await getDb().select({
    id: project.id, organizationId: project.organizationId, name: project.name, status: project.status, avance: project.avance,
    businessName: schema.organization.name, version: projectShare.version, showTasks: projectShare.showTasks,
  }).from(projectShare).innerJoin(project, eq(project.id, projectShare.projectId)).innerJoin(schema.organization, eq(schema.organization.id, project.organizationId))
    .where(and(eq(projectShare.projectId, projectId), eq(projectShare.active, true), isNull(project.archivedAt))).limit(1);
  return row && progressTokenMatches(token, row.id, row.version) ? row : null;
}

/** Lo que ve el cliente. Se elige campo por campo: nada de dinero, horas, notas internas ni personas del equipo. */
export async function publicProgress(token: string) {
  const shared = await sharedProject(token);
  if (!shared) return null;
  const [{ steps }, tasks, notes] = await Promise.all([
    listProjectSteps(shared.organizationId, shared.id),
    shared.showTasks
      // Terminar una tarea desde su panel también la archiva: esa sí cuenta como hecha.
      ? getDb().select({ id: projectTask.id, title: projectTask.title, estado: projectTask.estado }).from(projectTask)
        .where(scoped(projectTask.organizationId, shared.organizationId, and(eq(projectTask.projectId, shared.id), or(isNull(projectTask.archivedAt), eq(projectTask.estado, "terminado")))))
        .orderBy(asc(projectTask.createdAt))
      : [],
    notesOf(shared.organizationId, shared.id),
  ]);
  return {
    businessName: shared.businessName, name: shared.name, status: shared.status, avance: shared.avance,
    steps: steps.map((step) => ({ key: step.key, label: step.label, status: step.status })),
    tasks, notes,
  };
}

export async function addClientNote(token: string, input: { name: string; body: string }) {
  const shared = await sharedProject(token);
  if (!shared) return null;
  const db = getDb();
  const [today] = await db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(projectClientNote)
    .where(scoped(projectClientNote.organizationId, shared.organizationId, and(eq(projectClientNote.projectId, shared.id), gt(projectClientNote.createdAt, new Date(Date.now() - 86_400_000)))));
  if ((today?.total ?? 0) >= MAX_NOTES_PER_DAY) throw new ProjectError(429, "Este proyecto ya recibió muchas notas hoy. Intenta mañana.");
  const note = { id: newId("projectClientNote"), name: input.name, body: input.body, createdAt: new Date() };
  await db.insert(projectClientNote).values({ ...note, organizationId: shared.organizationId, projectId: shared.id });
  notifySoon(shared.organizationId, "project.client_note");
  return note;
}

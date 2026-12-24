import { asc, eq, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { ensureRentasSchema } from "@/server/rentas/schema";
import { ensureExpedientesSchema } from "./schema";

export type ExpedienteScope = "contrato" | "cliente" | "expediente";

export function normalizeFolderPath(value: string): string | null {
  const parts = value.split(/[\\/]+/).map((part) => part.trim());
  if (parts.length === 0 || parts.length > 8) return null;
  const safe = parts.map((part) => part.replace(/[^\p{L}\p{N} ._-]/gu, "_").trim().slice(0, 80));
  if (safe.some((part) => !part || part === "." || part === "..")) return null;
  const path = safe.join("/");
  return path.length <= 500 ? path : null;
}

export async function validateExpedienteOwner(input: {
  organizationId: string;
  scope: ExpedienteScope;
  ownerId: string;
  access?: { userId: string; admin: boolean };
}): Promise<boolean> {
  await ensureExpedientesSchema();
  const db = getDb();
  if (input.scope === "expediente") {
    const rows = await db.select({ id: schema.expediente.id, assignedUserId: schema.expediente.assignedUserId }).from(schema.expediente)
      .where(scoped(schema.expediente.organizationId, input.organizationId, eq(schema.expediente.id, input.ownerId))).limit(1);
    return Boolean(rows[0] && (!input.access || input.access.admin || rows[0].assignedUserId === input.access.userId));
  }
  if (input.scope === "cliente") {
    const rows = await db.select({ id: schema.contact.id, assignedUserId: schema.contact.assignedUserId }).from(schema.contact)
      .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.ownerId))).limit(1);
    return Boolean(rows[0] && (!input.access || input.access.admin || rows[0].assignedUserId === input.access.userId));
  }
  await ensureRentasSchema();
  const rows = await db.select({ id: schema.rentalContract.id, assignedUserId: schema.rentalContract.assignedUserId, contactAssignedUserId: schema.contact.assignedUserId })
    .from(schema.rentalContract)
    .leftJoin(schema.contact, eq(schema.contact.id, schema.rentalContract.contactId))
    .where(scoped(schema.rentalContract.organizationId, input.organizationId, eq(schema.rentalContract.id, input.ownerId))).limit(1);
  const row = rows[0];
  return Boolean(row && (!input.access || input.access.admin || row.assignedUserId === input.access.userId || row.contactAssignedUserId === input.access.userId));
}

export async function listExpedienteFolders(input: {
  organizationId: string;
  scope: ExpedienteScope;
  ownerId: string;
}) {
  await ensureExpedientesSchema();
  return getDb().select().from(schema.expedienteFolder)
    .where(scoped(
      schema.expedienteFolder.organizationId,
      input.organizationId,
      eq(schema.expedienteFolder.scope, input.scope),
      eq(schema.expedienteFolder.ownerId, input.ownerId)
    ))
    .orderBy(asc(schema.expedienteFolder.path));
}

export async function listAllExpedienteFolders(organizationId: string) {
  await ensureExpedientesSchema();
  return getDb().select().from(schema.expedienteFolder)
    .where(scoped(schema.expedienteFolder.organizationId, organizationId))
    .orderBy(asc(schema.expedienteFolder.path));
}

/** Crea los segmentos padre que falten y devuelve la ruta normalizada completa. */
export async function ensureExpedienteFolderPath(input: {
  organizationId: string;
  scope: ExpedienteScope;
  ownerId: string;
  path: string;
  createdBy?: string | null;
}): Promise<string | null> {
  await ensureExpedientesSchema();
  const normalized = normalizeFolderPath(input.path);
  if (!normalized) return null;
  const db = getDb();
  let parentPath: string | null = null;
  const segments = normalized.split("/");
  for (const [index, name] of segments.entries()) {
    const path = segments.slice(0, index + 1).join("/");
    const [existing] = await db.select({ id: schema.expedienteFolder.id }).from(schema.expedienteFolder)
      .where(scoped(
        schema.expedienteFolder.organizationId,
        input.organizationId,
        eq(schema.expedienteFolder.scope, input.scope),
        eq(schema.expedienteFolder.ownerId, input.ownerId),
        eq(schema.expedienteFolder.path, path)
      )).limit(1);
    if (!existing) {
      await db.insert(schema.expedienteFolder).values({
        id: newId("expedienteFolder"),
        organizationId: input.organizationId,
        scope: input.scope,
        ownerId: input.ownerId,
        name,
        path,
        parentPath,
        createdBy: input.createdBy ?? null,
      }).onConflictDoNothing();
    }
    parentPath = path;
  }
  return normalized;
}

export async function createExpedienteSubfolder(input: {
  organizationId: string;
  actorUserId: string;
  scope: ExpedienteScope;
  ownerId: string;
  name: string;
  parentPath?: string | null;
}) {
  if (!(await validateExpedienteOwner(input))) return null;
  const name = input.name.trim().replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 80);
  if (!name || name === "." || name === ".." || /[\\/]/.test(input.name)) return null;
  const parent = input.parentPath ? normalizeFolderPath(input.parentPath) : null;
  if (input.parentPath && !parent) return null;
  if (parent) {
    const [parentFolder] = await getDb().select({ id: schema.expedienteFolder.id }).from(schema.expedienteFolder)
      .where(scoped(
        schema.expedienteFolder.organizationId,
        input.organizationId,
        eq(schema.expedienteFolder.scope, input.scope),
        eq(schema.expedienteFolder.ownerId, input.ownerId),
        eq(schema.expedienteFolder.path, parent)
      )).limit(1);
    if (!parentFolder) return null;
  }
  const path = parent ? `${parent}/${name}` : name;
  if (path.length > 500) return null;
  const folderPath = await ensureExpedienteFolderPath({
    organizationId: input.organizationId,
    scope: input.scope,
    ownerId: input.ownerId,
    path,
    createdBy: input.actorUserId,
  });
  if (!folderPath) return null;
  const [folder] = await getDb().select().from(schema.expedienteFolder)
    .where(scoped(
      schema.expedienteFolder.organizationId,
      input.organizationId,
      eq(schema.expedienteFolder.scope, input.scope),
      eq(schema.expedienteFolder.ownerId, input.ownerId),
      eq(schema.expedienteFolder.path, folderPath)
    )).limit(1);
  return folder ?? null;
}

/** Elimina una carpeta y deja sus documentos en la carpeta padre o en la raíz. */
export async function deleteExpedienteFolder(input: {
  organizationId: string;
  scope: ExpedienteScope;
  ownerId: string;
  folderId: string;
}): Promise<boolean> {
  await ensureExpedientesSchema();
  const db = getDb();
  const [folder] = await db.select({ path: schema.expedienteFolder.path })
    .from(schema.expedienteFolder)
    .where(scoped(
      schema.expedienteFolder.organizationId,
      input.organizationId,
      eq(schema.expedienteFolder.id, input.folderId),
      eq(schema.expedienteFolder.scope, input.scope),
      eq(schema.expedienteFolder.ownerId, input.ownerId),
    ))
    .limit(1);
  if (!folder) return false;

  const parentPath = folder.path.includes("/") ? folder.path.slice(0, folder.path.lastIndexOf("/")) : "";
  // starts_with y no LIKE: los nombres llevan «_», que en LIKE es comodín y
  // alcanzaría carpetas hermanas.
  const descendantPrefix = `${folder.path}/`;
  await db.transaction(async (tx) => {
    await tx.update(schema.expedienteDocumento)
      .set({ folder: parentPath })
      .where(scoped(
        schema.expedienteDocumento.organizationId,
        input.organizationId,
        eq(schema.expedienteDocumento.scope, input.scope),
        eq(schema.expedienteDocumento.ownerId, input.ownerId),
        or(
          eq(schema.expedienteDocumento.folder, folder.path),
          sql`starts_with(${schema.expedienteDocumento.folder}, ${descendantPrefix})`,
        ),
      ));
    await tx.delete(schema.expedienteFolder)
      .where(scoped(
        schema.expedienteFolder.organizationId,
        input.organizationId,
        eq(schema.expedienteFolder.scope, input.scope),
        eq(schema.expedienteFolder.ownerId, input.ownerId),
        sql`starts_with(${schema.expedienteFolder.path}, ${descendantPrefix})`,
      ));
    await tx.delete(schema.expedienteFolder)
      .where(scoped(
        schema.expedienteFolder.organizationId,
        input.organizationId,
        eq(schema.expedienteFolder.id, input.folderId),
      ));
  });
  return true;
}

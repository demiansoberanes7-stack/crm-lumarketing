import { readdir, stat, unlink } from "node:fs/promises";
import { and, desc, eq, exists, gt, inArray, isNotNull, isNull, lt, notExists, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { CATALOG_DIR } from "@/lib/product-images";
import {
  LEFTOVER_BATCH,
  type LeftoverFileCategory,
  type LeftoverGroup,
  type LeftoverItem,
  type LeftoverRowCategory,
  type LeftoversImpact,
  type LeftoverTarget,
} from "@/lib/data-leftovers";
import { removeTaskEvent, taskEventRefFor } from "@/server/agenda/tasks-sync";
import { removeProductImageFilesByPath } from "@/server/catalog/images";
import {
  expandCleanupSelection,
  recalculateCharges,
  insertCleanupBackup,
  TABLE_MAP,
  type CleanupPlan,
  type CleanupSelection,
} from "@/server/data-cleanup";
import { allowLongStatements } from "@/server/statement-timeout";
import { buildCleanupFileArchive } from "@/server/data-cleanup-files";
import { publish } from "@/server/events/bus";
import { optimizedWebpStoragePath } from "@/server/media-optimization";
import { resolveMediaFile } from "@/server/media-path";

/**
 * Purga de lo que la app ya da por borrado pero sigue guardado.
 *
 * «Eliminar» un prospecto, un proyecto o una cotización solo les pone
 * `archived_at`; las propiedades se retiran con su estado. Aquí se listan y se
 * borran de verdad. Nada vigente puede entrar: el filtro de cada categoría se
 * vuelve a exigir dentro de la transacción, con las filas bloqueadas, y lo que
 * aún sostiene datos vigentes (cobros, contratos…) se conserva.
 */

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Row = Record<string, unknown>;

export class LeftoversChangedError extends Error {
  constructor(message = "Algunos registros cambiaron o ya no se pueden borrar. No se borró nada; actualiza la lista.") {
    super(message);
    this.name = "LeftoversChangedError";
  }
}

/** Un archivo recién subido puede no tener todavía su fila: se deja en paz un día. */
const FILE_GRACE_MS = 24 * 60 * 60 * 1000;
/** Margen bajo el límite de 128 MiB de la copia de adjuntos. */
const FILE_BATCH_BYTES = 100 * 1024 * 1024;

type Blocker = { label: string; table: PgTable; column: PgColumn; org: PgColumn; where?: () => SQL | undefined };

type RowCategory = {
  label: string;
  description: string;
  /** Clave en `TABLE_MAP`. */
  tableKey: string;
  id: PgColumn;
  org: PgColumn;
  removedAt: PgColumn;
  /** Condición que distingue lo borrado de lo vigente. */
  removed: () => SQL | undefined;
  item: (row: Row) => { name: string; detail: string | null };
  blockers: Blocker[];
};

const s = schema;
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

const ROWS: Record<LeftoverRowCategory, RowCategory> = {
  contacts: {
    label: "Clientes y prospectos",
    description: "Eliminados del directorio. Se borran también sus notas, oportunidades, documentos y su conversación, que todavía se ve en la Bandeja.",
    tableKey: "contacts",
    id: s.contact.id, org: s.contact.organizationId, removedAt: s.contact.archivedAt,
    removed: () => isNotNull(s.contact.archivedAt),
    item: (row) => ({ name: String(row.name), detail: text(row.phone) ?? text(row.channel) }),
    blockers: [
      { label: "cotizaciones activas", table: s.quote, column: s.quote.contactId, org: s.quote.organizationId, where: () => isNull(s.quote.archivedAt) },
      { label: "proyectos activos", table: s.project, column: s.project.contactId, org: s.project.organizationId, where: () => isNull(s.project.archivedAt) },
      { label: "cobros", table: s.charge, column: s.charge.contactId, org: s.charge.organizationId },
      { label: "pagos", table: s.payment, column: s.payment.contactId, org: s.payment.organizationId },
      { label: "contratos de renta", table: s.rentalContract, column: s.rentalContract.contactId, org: s.rentalContract.organizationId },
      { label: "contratos", table: s.contractDocument, column: s.contractDocument.contactId, org: s.contractDocument.organizationId },
      { label: "cierres", table: s.closing, column: s.closing.contactId, org: s.closing.organizationId },
      { label: "ofertas de propiedad", table: s.propertyOffer, column: s.propertyOffer.contactId, org: s.propertyOffer.organizationId },
      { label: "órdenes de servicio", table: s.serviceOrder, column: s.serviceOrder.contactId, org: s.serviceOrder.organizationId },
      { label: "ventas de marketplace", table: s.marketplaceOrder, column: s.marketplaceOrder.contactId, org: s.marketplaceOrder.organizationId },
      {
        label: "citas próximas", table: s.booking, column: s.booking.contactId, org: s.booking.organizationId,
        where: () => and(eq(s.booking.status, "agendada"), gt(s.booking.scheduledAt, new Date())),
      },
    ],
  },
  leads: {
    label: "Oportunidades del pipeline",
    description: "Quitadas del tablero, de clientes que siguen vigentes. El cliente no se toca.",
    tableKey: "leads",
    id: s.lead.id, org: s.lead.organizationId, removedAt: s.lead.archivedAt,
    // Las de un contacto eliminado se van con él; listarlas aquí sería duplicarlas.
    removed: () => and(
      isNotNull(s.lead.archivedAt),
      exists(getDb().select({ one: sql`1` }).from(s.contact)
        .where(and(eq(s.contact.id, s.lead.contactId), isNull(s.contact.archivedAt))))
    ),
    item: (row) => ({ name: text(row.contactName) ?? "Oportunidad", detail: text(row.stageName) }),
    blockers: [{
      label: "una venta ganada", table: s.lead, column: s.lead.id, org: s.lead.organizationId,
      where: () => exists(getDb().select({ one: sql`1` }).from(s.pipelineStage)
        .where(and(eq(s.pipelineStage.id, s.lead.stageId), eq(s.pipelineStage.kind, "won")))),
    }],
  },
  properties: {
    label: "Propiedades retiradas",
    description: "Fichas del inventario en estado «Retirado». Se borran con sus fotos y costos.",
    tableKey: "catalogProducts",
    id: s.catalogProduct.id, org: s.catalogProduct.organizationId, removedAt: s.catalogProduct.updatedAt,
    removed: () => eq(s.catalogProduct.estado, "retirado"),
    item: (row) => ({ name: String(row.name), detail: row.tipo === "inmueble" ? "Inmueble" : "Producto" }),
    blockers: [
      { label: "cierres", table: s.closing, column: s.closing.productId, org: s.closing.organizationId },
      { label: "ofertas de propiedad", table: s.propertyOffer, column: s.propertyOffer.propertyId, org: s.propertyOffer.organizationId },
      { label: "contratos de renta", table: s.rentalContract, column: s.rentalContract.inventoryId, org: s.rentalContract.organizationId },
    ],
  },
  quotes: {
    label: "Cotizaciones",
    description: "Cotizaciones archivadas, con sus partidas e historial.",
    tableKey: "quotes",
    id: s.quote.id, org: s.quote.organizationId, removedAt: s.quote.archivedAt,
    removed: () => isNotNull(s.quote.archivedAt),
    item: (row) => ({ name: String(row.quoteNumber), detail: text(row.title) }),
    blockers: [
      { label: "un proyecto", table: s.projectQuote, column: s.projectQuote.quoteId, org: s.projectQuote.organizationId },
      { label: "órdenes de servicio", table: s.serviceOrder, column: s.serviceOrder.quoteId, org: s.serviceOrder.organizationId },
      { label: "cobros", table: s.charge, column: s.charge.quoteId, org: s.charge.organizationId },
    ],
  },
  projects: {
    label: "Proyectos",
    description: "Proyectos archivados, con sus etapas, partidas y tareas.",
    tableKey: "projects",
    id: s.project.id, org: s.project.organizationId, removedAt: s.project.archivedAt,
    removed: () => isNotNull(s.project.archivedAt),
    item: (row) => ({ name: String(row.name), detail: text(row.code) }),
    blockers: [
      { label: "órdenes de servicio", table: s.serviceOrder, column: s.serviceOrder.projectId, org: s.serviceOrder.organizationId },
    ],
  },
  tasks: {
    label: "Tareas",
    description: "Tareas archivadas. Si tienen evento en Google Calendar, también se quita.",
    tableKey: "projectTasks",
    id: s.projectTask.id, org: s.projectTask.organizationId, removedAt: s.projectTask.archivedAt,
    removed: () => isNotNull(s.projectTask.archivedAt),
    item: (row) => ({ name: String(row.title), detail: text(row.estado) }),
    blockers: [],
  },
  suppliers: {
    label: "Proveedores y alianzas",
    description: "Proveedores archivados, con sus servicios.",
    tableKey: "suppliers",
    id: s.supplier.id, org: s.supplier.organizationId, removedAt: s.supplier.archivedAt,
    removed: () => isNotNull(s.supplier.archivedAt),
    item: (row) => ({ name: String(row.name), detail: text(row.category) }),
    blockers: [
      { label: "propiedades o productos", table: s.catalogProduct, column: s.catalogProduct.supplierId, org: s.catalogProduct.organizationId },
      { label: "costos de servicio", table: s.serviceCost, column: s.serviceCost.supplierId, org: s.serviceCost.organizationId },
    ],
  },
};

const FILES: Record<LeftoverFileCategory, { label: string; description: string }> = {
  chatFiles: {
    label: "Archivos de chats borrados",
    description: "Fotos, audios y documentos que llegaron por mensajes que ya no existen.",
  },
  documents: {
    label: "Documentos sin dueño",
    description: "PDF de expedientes, clientes o rentas que ya no existen.",
  },
  propertyPhotos: {
    label: "Fotos de propiedades borradas",
    description: "Imágenes que quedaron en el servidor sin propiedad ni cotización que las use.",
  },
};

/** Motivos por los que cada id debe conservarse. */
async function findBlockers(db: Db | Tx, organizationId: string, category: RowCategory, ids: string[]) {
  const reasons = new Map<string, string[]>();
  if (ids.length === 0) return reasons;
  for (const blocker of category.blockers) {
    const rows = await db.selectDistinct({ id: blocker.column }).from(blocker.table)
      .where(scoped(blocker.org, organizationId, inArray(blocker.column, ids), blocker.where?.()));
    for (const row of rows) {
      const id = String(row.id);
      reasons.set(id, [...(reasons.get(id) ?? []), blocker.label]);
    }
  }
  return reasons;
}

async function listRows(organizationId: string, key: LeftoverRowCategory): Promise<LeftoverGroup> {
  const db = getDb();
  const category = ROWS[key];
  const table = TABLE_MAP[category.tableKey]!.table as PgTable;
  const where = scoped(category.org, organizationId, category.removed());
  const [rows, total] = await Promise.all([
    db.select().from(table).where(where).orderBy(desc(category.removedAt), category.id).limit(LEFTOVER_BATCH) as Promise<Row[]>,
    db.$count(table, where),
  ]);
  if (key === "leads" && rows.length > 0) {
    const names = await db.select({ id: s.lead.id, contactName: s.contact.name, stageName: s.pipelineStage.name })
      .from(s.lead)
      .innerJoin(s.contact, eq(s.contact.id, s.lead.contactId))
      .innerJoin(s.pipelineStage, eq(s.pipelineStage.id, s.lead.stageId))
      .where(scoped(s.lead.organizationId, organizationId, inArray(s.lead.id, rows.map((row) => String(row.id)))));
    const byId = new Map(names.map((name) => [name.id, name]));
    for (const row of rows) Object.assign(row, byId.get(String(row.id)), { id: row.id });
  }
  const blockers = await findBlockers(db, organizationId, category, rows.map((row) => String(row.id)));
  const removedAtKey = key === "properties" ? "updatedAt" : "archivedAt";
  const items: LeftoverItem[] = rows.map((row) => ({
    id: String(row.id),
    ...category.item(row),
    removedAt: (row[removedAtKey] as Date).toISOString(),
    blockedBy: blockers.get(String(row.id)) ?? [],
  }));
  return { key, label: category.label, description: category.description, total, items };
}

const orphanChatFiles = (organizationId: string) => scoped(
  s.mediaAsset.organizationId,
  organizationId,
  lt(s.mediaAsset.createdAt, new Date(Date.now() - FILE_GRACE_MS)),
  notExists(getDb().select({ one: sql`1` }).from(s.message).where(eq(s.message.mediaAssetId, s.mediaAsset.id)))
);

/** El dueño de un documento es polimórfico (`scope` + `owner_id`), sin clave foránea. */
const orphanDocuments = (organizationId: string) => {
  const ownerGone = (scope: string, table: PgTable, id: PgColumn) => and(
    eq(s.expedienteDocumento.scope, scope),
    notExists(getDb().select({ one: sql`1` }).from(table).where(eq(id, s.expedienteDocumento.ownerId)))
  );
  return scoped(
    s.expedienteDocumento.organizationId,
    organizationId,
    or(
      ownerGone("expediente", s.expediente, s.expediente.id),
      ownerGone("cliente", s.contact, s.contact.id),
      ownerGone("contrato", s.rentalContract, s.rentalContract.id)
    )
  );
};

/** Rutas `catalog/…` que alguna propiedad o cotización todavía usa. */
async function usedCatalogPaths(db: Db | Tx, organizationId: string): Promise<Set<string>> {
  const images = await db.select({ path: s.productImage.storagePath, ficha: s.productImage.fichaStoragePath })
    .from(s.productImage).where(scoped(s.productImage.organizationId, organizationId));
  return new Set([
    ...images.flatMap((image) => [image.path, image.ficha].filter((path): path is string => Boolean(path))),
    ...await quotedCatalogPaths(db, organizationId),
  ]);
}

/** La cotización guarda la foto que vio el cliente, aunque la propiedad ya no exista. */
async function quotedCatalogPaths(db: Db | Tx, organizationId: string): Promise<string[]> {
  const rows = await db.selectDistinct({ path: s.quoteItem.imageStoragePath }).from(s.quoteItem)
    .where(scoped(s.quoteItem.organizationId, organizationId, isNotNull(s.quoteItem.imageStoragePath)));
  return rows.map((row) => row.path!);
}

async function orphanPropertyPhotos(organizationId: string): Promise<string[]> {
  const dir = resolveMediaFile(organizationId, CATALOG_DIR);
  if (!dir) return [];
  const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [] as string[];
    throw error;
  });
  if (names.length === 0) return [];
  const used = await usedCatalogPaths(getDb(), organizationId);
  // La variante optimizada vive y muere con su original.
  for (const path of [...used]) used.add(optimizedWebpStoragePath(path));
  const orphans: string[] = [];
  for (const name of names) {
    if (used.has(`${CATALOG_DIR}/${name}`)) continue;
    const absolute = resolveMediaFile(organizationId, CATALOG_DIR, name);
    if (!absolute) continue;
    const info = await stat(absolute).catch(() => null);
    if (info?.isFile() && info.mtimeMs < Date.now() - FILE_GRACE_MS) orphans.push(absolute);
  }
  return orphans;
}

export async function listLeftovers(organizationId: string): Promise<LeftoverGroup[]> {
  const db = getDb();
  const [rows, chatFiles, documents, photos] = await Promise.all([
    Promise.all((Object.keys(ROWS) as LeftoverRowCategory[]).map((key) => listRows(organizationId, key))),
    db.$count(s.mediaAsset, orphanChatFiles(organizationId)),
    db.$count(s.expedienteDocumento, orphanDocuments(organizationId)),
    orphanPropertyPhotos(organizationId),
  ]);
  const files = { chatFiles, documents, propertyPhotos: photos.length };
  return [
    ...rows,
    ...(Object.keys(FILES) as LeftoverFileCategory[]).map((key) => ({ key, ...FILES[key], total: files[key], items: null })),
  ];
}

/** Bloquea las filas pedidas y exige que TODAS sigan borradas y sin vínculos vigentes. */
async function selectRows(tx: Tx, organizationId: string, key: LeftoverRowCategory, ids: string[]): Promise<Row[]> {
  const category = ROWS[key];
  const table = TABLE_MAP[category.tableKey]!.table as PgTable;
  const rows = await tx.select().from(table)
    .where(scoped(category.org, organizationId, inArray(category.id, ids), category.removed()))
    .for("update") as Row[];
  const blockers = await findBlockers(tx, organizationId, category, ids);
  if (rows.length !== ids.length || blockers.size > 0) throw new LeftoversChangedError();
  return rows;
}

async function buildPlan(tx: Tx, organizationId: string, target: LeftoverTarget): Promise<CleanupPlan> {
  const selection: CleanupSelection = {};
  if (target.kind === "files") {
    if (target.category === "chatFiles") {
      const rows = await tx.select().from(s.mediaAsset).where(orphanChatFiles(organizationId))
        .orderBy(s.mediaAsset.createdAt).limit(LEFTOVER_BATCH).for("update");
      selection.mediaAssets = withinBytes(rows, (row) => row.fileSize ?? 0);
    } else if (target.category === "documents") {
      const rows = await tx.select().from(s.expedienteDocumento).where(orphanDocuments(organizationId))
        .orderBy(s.expedienteDocumento.createdAt).limit(LEFTOVER_BATCH).for("update");
      selection.expedienteDocuments = withinBytes(rows, (row) => row.bytes);
    }
    return expandCleanupSelection(tx, organizationId, selection);
  }

  const { category, ids } = target;
  selection[ROWS[category].tableKey] = await selectRows(tx, organizationId, category, ids);
  if (category === "projects") {
    // Su clave foránea es SET NULL: sin esto quedarían como tareas sueltas.
    selection.projectTasks = await tx.select().from(s.projectTask)
      .where(scoped(s.projectTask.organizationId, organizationId, inArray(s.projectTask.projectId, ids)));
  }
  if (category === "contacts") {
    selection.expedienteDocuments = await tx.select().from(s.expedienteDocumento).where(scoped(
      s.expedienteDocumento.organizationId, organizationId,
      eq(s.expedienteDocumento.scope, "cliente"), inArray(s.expedienteDocumento.ownerId, ids)
    ));
    selection.expedienteFolders = await tx.select().from(s.expedienteFolder).where(scoped(
      s.expedienteFolder.organizationId, organizationId,
      eq(s.expedienteFolder.scope, "cliente"), inArray(s.expedienteFolder.ownerId, ids)
    ));
  }
  const plan = await expandCleanupSelection(tx, organizationId, selection);
  const messages = (plan.records.messages ?? []) as Row[];
  const assetIds = [...new Set(messages.map((row) => row.mediaAssetId).filter((id): id is string => typeof id === "string"))];
  if (assetIds.length === 0) return plan;

  // El mensaje apunta al adjunto, no al revés: la cascada no lo alcanza.
  const messageIds = new Set(messages.map((row) => row.id));
  const uses = await tx.select({ id: s.message.id, assetId: s.message.mediaAssetId }).from(s.message)
    .where(scoped(s.message.organizationId, organizationId, inArray(s.message.mediaAssetId, assetIds)));
  const shared = new Set(uses.filter((use) => !messageIds.has(use.id)).map((use) => use.assetId));
  const free = assetIds.filter((id) => !shared.has(id));
  if (free.length > 0) {
    const assets = await tx.select().from(s.mediaAsset)
      .where(scoped(s.mediaAsset.organizationId, organizationId, inArray(s.mediaAsset.id, free)));
    plan.records.mediaAssets = assets;
    plan.totalCount += assets.length;
  }
  return plan;
}

/** Tanda que cabe en la copia; siempre incluye al menos un archivo para poder avanzar. */
function withinBytes<T>(rows: T[], size: (row: T) => number): T[] {
  let total = 0;
  const end = rows.findIndex((row, index) => (total += size(row)) > FILE_BATCH_BYTES && index > 0);
  return end === -1 ? rows : rows.slice(0, end);
}

const RECORD_LABELS: Record<string, string> = {
  contacts: "Clientes y prospectos", leads: "Oportunidades", catalogProducts: "Propiedades", quotes: "Cotizaciones",
  projects: "Proyectos", projectTasks: "Tareas", suppliers: "Proveedores", conversations: "Conversaciones",
  messages: "Mensajes", contactNotes: "Notas", mediaAssets: "Archivos de chat", expedienteDocuments: "Documentos",
  productImages: "Fotos", productCostLines: "Costos", supplierServices: "Servicios de proveedor", quoteItem: "Partidas",
  projectItem: "Partidas",
};

function impactOf(plan: CleanupPlan): LeftoversImpact {
  const counts = new Map<string, number>();
  for (const [key, rows] of Object.entries(plan.records)) {
    if (rows.length === 0) continue;
    const label = RECORD_LABELS[key] ?? "Historial y otros vínculos";
    counts.set(label, (counts.get(label) ?? 0) + rows.length);
  }
  return {
    total: plan.totalCount,
    affected: [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
  };
}

export async function previewLeftovers(organizationId: string, target: LeftoverTarget): Promise<LeftoversImpact> {
  if (target.category === "propertyPhotos") {
    const count = Math.min((await orphanPropertyPhotos(organizationId)).length, LEFTOVER_BATCH);
    return { total: count, affected: [{ label: "Fotos", count }] };
  }
  return impactOf(await getDb().transaction((tx) => buildPlan(tx, organizationId, target)));
}

/** Rutas absolutas borradas; devuelve cuántas no se pudieron quitar. */
async function unlinkAll(paths: string[]): Promise<number> {
  const results = await Promise.allSettled(paths.map((path) => unlink(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  })));
  return results.filter((result) => result.status === "rejected").length;
}

export type LeftoversActor = { organizationId: string; organizationName: string; userId: string; email: string };
export type LeftoversResult = LeftoversImpact & { backupId: string | null; hasFiles: boolean; fileFailures: number };

export async function deleteLeftovers(actor: LeftoversActor, target: LeftoverTarget): Promise<LeftoversResult> {
  const { organizationId } = actor;
  const db = getDb();
  const audit = (tx: Db | Tx, impact: LeftoversImpact, backupId: string | null) =>
    tx.insert(s.instanceAdminAudit).values({
      id: crypto.randomUUID(), actorUserId: actor.userId, actorEmail: actor.email,
      action: "data_leftovers.delete", targetOrganizationId: organizationId, targetOrganizationName: actor.organizationName,
      metadata: { category: target.category, status: `${impact.total} eliminados`, affected: impact.affected, backupId },
    });

  if (target.category === "propertyPhotos") {
    const paths = (await orphanPropertyPhotos(organizationId)).slice(0, LEFTOVER_BATCH);
    const fileFailures = await unlinkAll(paths);
    const count = paths.length - fileFailures;
    const impact = { total: count, affected: [{ label: "Fotos", count }] };
    await audit(db, impact, null);
    return { ...impact, backupId: null, hasFiles: false, fileFailures };
  }

  const { plan, archive, backupId, quoted, taskEvents } = await db.transaction(async (tx) => {
    await allowLongStatements(tx);
    const plan = await buildPlan(tx, organizationId, target);
    if (plan.totalCount === 0) throw new LeftoversChangedError("Ya no queda nada por borrar en esta sección. Actualiza la lista.");
    const archive = await buildCleanupFileArchive(organizationId, plan.records, { allowMissing: true });
    const backupId = await insertCleanupBackup(tx, {
      organizationId, requestedBy: actor.userId, scope: { leftovers: target }, plan, fileArchive: archive,
    });

    const taskEvents: Array<{ eventId: string | null; userId: string | null }> = [];
    for (const task of (plan.records.projectTasks ?? []) as Array<typeof s.projectTask.$inferSelect>) {
      const ref = task.googleEventId ? await taskEventRefFor(organizationId, task.id) : null;
      if (ref) taskEvents.push(ref);
    }

    // Lo que la cascada no alcanza va aparte; el resto cae con la fila principal.
    const keys = ["projectTasks", "expedienteDocuments", "expedienteFolders", ...(target.kind === "rows" ? [ROWS[target.category].tableKey] : []), "mediaAssets"];
    for (const key of new Set(keys)) {
      const ids = ((plan.records[key] ?? []) as Row[]).map((row) => String(row.id));
      if (ids.length === 0) continue;
      const { table, orgColumn } = TABLE_MAP[key]!;
      await tx.delete(table).where(scoped(orgColumn, organizationId, inArray(table.id, ids)));
    }
    if (plan.records.payments?.length) await recalculateCharges(tx, organizationId);
    const quoted = await quotedCatalogPaths(tx, organizationId);
    await audit(tx, impactOf(plan), backupId);
    return { plan, archive, backupId, quoted: new Set(quoted), taskEvents };
  });

  // A partir de aquí la base ya confirmó: nada de esto puede deshacer el borrado.
  const images = (plan.records.productImages ?? []) as Array<typeof s.productImage.$inferSelect>;
  const imagePaths = images.flatMap((image) => [image.storagePath, image.fichaStoragePath].filter((path): path is string => Boolean(path)));
  const catalogFiles = new Set(imagePaths.map((path) => resolveMediaFile(organizationId, ...path.split("/"))));
  const fileFailures = await unlinkAll(archive.pathsToDelete.filter((path) => !catalogFiles.has(path)));
  await removeProductImageFilesByPath(organizationId, imagePaths.filter((path) => !quoted.has(path)));
  for (const event of taskEvents) await removeTaskEvent(organizationId, event.eventId, event.userId);
  const conversationIds = ((plan.records.conversations ?? []) as Row[]).map((row) => String(row.id));
  if (conversationIds.length > 0) publish(organizationId, { type: "conversation.deleted", data: { conversationIds } });

  return { ...impactOf(plan), backupId, hasFiles: Boolean(archive.ciphertext), fileFailures };
}

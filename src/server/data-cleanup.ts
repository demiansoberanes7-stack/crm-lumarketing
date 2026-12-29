import { getDb, schema } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { newId } from "@/lib/db/ids";
import type { CleanupFileArchive } from "@/server/data-cleanup-files";
import { and, eq, getTableColumns, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { scoped } from "@/lib/db/tenant";

export type TableEntry = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  orgColumn: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  dateColumn: any;
};

export const TABLE_MAP: Record<string, TableEntry> = {
  contacts: { table: schema.contact, orgColumn: schema.contact.organizationId, dateColumn: schema.contact.createdAt },
  contactNotes: { table: schema.contactNote, orgColumn: schema.contactNote.organizationId, dateColumn: schema.contactNote.createdAt },
  messages: { table: schema.message, orgColumn: schema.message.organizationId, dateColumn: schema.message.createdAt },
  conversations: { table: schema.conversation, orgColumn: schema.conversation.organizationId, dateColumn: schema.conversation.createdAt },
  leads: { table: schema.lead, orgColumn: schema.lead.organizationId, dateColumn: schema.lead.createdAt },
  leadStageEvents: { table: schema.leadStageEvent, orgColumn: schema.leadStageEvent.organizationId, dateColumn: schema.leadStageEvent.createdAt },
  projects: { table: schema.project, orgColumn: schema.project.organizationId, dateColumn: schema.project.createdAt },
  projectStageEvents: { table: schema.projectStageEvent, orgColumn: schema.projectStageEvent.organizationId, dateColumn: schema.projectStageEvent.createdAt },
  projectTasks: { table: schema.projectTask, orgColumn: schema.projectTask.organizationId, dateColumn: schema.projectTask.createdAt },
  quotes: { table: schema.quote, orgColumn: schema.quote.organizationId, dateColumn: schema.quote.createdAt },
  quoteEvents: { table: schema.quoteEvent, orgColumn: schema.quoteEvent.organizationId, dateColumn: schema.quoteEvent.createdAt },
  charges: { table: schema.charge, orgColumn: schema.charge.organizationId, dateColumn: schema.charge.createdAt },
  payments: { table: schema.payment, orgColumn: schema.payment.organizationId, dateColumn: schema.payment.createdAt },
  expenses: { table: schema.expense, orgColumn: schema.expense.organizationId, dateColumn: schema.expense.createdAt },
  financialGoals: { table: schema.financialGoal, orgColumn: schema.financialGoal.organizationId, dateColumn: schema.financialGoal.createdAt },
  bookings: { table: schema.booking, orgColumn: schema.booking.organizationId, dateColumn: schema.booking.createdAt },
  offeredSlots: { table: schema.offeredSlot, orgColumn: schema.offeredSlot.organizationId, dateColumn: schema.offeredSlot.offeredAt },
  caltodoTasks: { table: schema.caltodoTask, orgColumn: schema.caltodoTask.organizationId, dateColumn: schema.caltodoTask.createdAt },
  outboundDeliveries: { table: schema.outboundDelivery, orgColumn: schema.outboundDelivery.organizationId, dateColumn: schema.outboundDelivery.createdAt },
  mediaAssets: { table: schema.mediaAsset, orgColumn: schema.mediaAsset.organizationId, dateColumn: schema.mediaAsset.createdAt },
  agentTestRuns: { table: schema.agentTestRun, orgColumn: schema.agentTestRun.organizationId, dateColumn: schema.agentTestRun.startedAt },
  agentTestCases: { table: schema.agentTestCase, orgColumn: schema.agentTestCase.organizationId, dateColumn: schema.agentTestCase.createdAt },
  emailMessages: { table: schema.emailMessage, orgColumn: schema.emailMessage.organizationId, dateColumn: schema.emailMessage.createdAt },
  // MCP: al purgar una organización no deben quedar credenciales ni bitácora.
  mcpActionAudit: { table: schema.mcpActionAudit, orgColumn: schema.mcpActionAudit.organizationId, dateColumn: schema.mcpActionAudit.createdAt },
  mcpAuthorizationCodes: { table: schema.mcpAuthorizationCode, orgColumn: schema.mcpAuthorizationCode.organizationId, dateColumn: schema.mcpAuthorizationCode.createdAt },
  mcpAccessTokens: { table: schema.mcpAccessToken, orgColumn: schema.mcpAccessToken.organizationId, dateColumn: schema.mcpAccessToken.createdAt },
  suppliers: { table: schema.supplier, orgColumn: schema.supplier.organizationId, dateColumn: schema.supplier.createdAt },
  supplierServices: { table: schema.supplierService, orgColumn: schema.supplierService.organizationId, dateColumn: schema.supplierService.createdAt },
  serviceCosts: { table: schema.serviceCost, orgColumn: schema.serviceCost.organizationId, dateColumn: schema.serviceCost.createdAt },
  expedientes: { table: schema.expediente, orgColumn: schema.expediente.organizationId, dateColumn: schema.expediente.createdAt },
  expedienteDocuments: { table: schema.expedienteDocumento, orgColumn: schema.expedienteDocumento.organizationId, dateColumn: schema.expedienteDocumento.createdAt },
  expedienteFolders: { table: schema.expedienteFolder, orgColumn: schema.expedienteFolder.organizationId, dateColumn: schema.expedienteFolder.createdAt },
  serviceOrders: { table: schema.serviceOrder, orgColumn: schema.serviceOrder.organizationId, dateColumn: schema.serviceOrder.createdAt },
  serviceOrderEvents: { table: schema.serviceOrderEvent, orgColumn: schema.serviceOrderEvent.organizationId, dateColumn: schema.serviceOrderEvent.createdAt },
  rentalContracts: { table: schema.rentalContract, orgColumn: schema.rentalContract.organizationId, dateColumn: schema.rentalContract.createdAt },
  closings: { table: schema.closing, orgColumn: schema.closing.organizationId, dateColumn: schema.closing.createdAt },
  advisorApplications: { table: schema.advisorApplication, orgColumn: schema.advisorApplication.organizationId, dateColumn: schema.advisorApplication.createdAt },
  propertyOffers: { table: schema.propertyOffer, orgColumn: schema.propertyOffer.organizationId, dateColumn: schema.propertyOffer.createdAt },
  propertyOfferEvents: { table: schema.propertyOfferEvent, orgColumn: schema.propertyOfferEvent.organizationId, dateColumn: schema.propertyOfferEvent.createdAt },
  contractDocuments: { table: schema.contractDocument, orgColumn: schema.contractDocument.organizationId, dateColumn: schema.contractDocument.createdAt },
  marketplaceOrders: { table: schema.marketplaceOrder, orgColumn: schema.marketplaceOrder.organizationId, dateColumn: schema.marketplaceOrder.createdAt },
  automationExecutions: { table: schema.automationExecution, orgColumn: schema.automationExecution.organizationId, dateColumn: schema.automationExecution.createdAt },
  inboundWebhookEvents: { table: schema.inboundWebhookEvent, orgColumn: schema.inboundWebhookEvent.organizationId, dateColumn: schema.inboundWebhookEvent.receivedAt },
  conversionEvents: { table: schema.conversionEvent, orgColumn: schema.conversionEvent.organizationId, dateColumn: schema.conversionEvent.createdAt },
  adAttributions: { table: schema.adAttribution, orgColumn: schema.adAttribution.organizationId, dateColumn: schema.adAttribution.createdAt },
  catalogProducts: { table: schema.catalogProduct, orgColumn: schema.catalogProduct.organizationId, dateColumn: schema.catalogProduct.createdAt },
  branches: { table: schema.branch, orgColumn: schema.branch.organizationId, dateColumn: schema.branch.createdAt },
  campaigns: { table: schema.campaign, orgColumn: schema.campaign.organizationId, dateColumn: schema.campaign.createdAt },
  adSets: { table: schema.adSet, orgColumn: schema.adSet.organizationId, dateColumn: schema.adSet.createdAt },
  adCreatives: { table: schema.adCreative, orgColumn: schema.adCreative.organizationId, dateColumn: schema.adCreative.createdAt },
  attributionEvents: { table: schema.attributionEvent, orgColumn: schema.attributionEvent.organizationId, dateColumn: schema.attributionEvent.createdAt },
  activityEvents: { table: schema.activityEvent, orgColumn: schema.activityEvent.organizationId, dateColumn: schema.activityEvent.createdAt },
  googleAdsMetrics: { table: schema.googleAdsMetric, orgColumn: schema.googleAdsMetric.organizationId, dateColumn: schema.googleAdsMetric.createdAt },
  productImages: { table: schema.productImage, orgColumn: schema.productImage.organizationId, dateColumn: schema.productImage.createdAt },
  productCostLines: { table: schema.productCostLine, orgColumn: schema.productCostLine.organizationId, dateColumn: schema.productCostLine.createdAt },
  branchInventories: { table: schema.branchInventory, orgColumn: schema.branchInventory.organizationId, dateColumn: schema.branchInventory.createdAt },
};

type SchemaTableInfo = {
  key: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: Record<string, any>;
  organizationKey: string | null;
};

type CascadeRelation = {
  child: SchemaTableInfo;
  childColumnKeys: string[];
  parentColumnKeys: string[];
};

function discoverSchemaTables(): SchemaTableInfo[] {
  const tables: SchemaTableInfo[] = [];
  for (const [key, table] of Object.entries(schema)) {
    try {
      getTableConfig(table as never);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const columns = getTableColumns(table as never) as Record<string, any>;
      const organizationKey = Object.keys(columns).find((column) => column === "organizationId") ?? null;
      tables.push({ key, table, columns, organizationKey });
    } catch {
      // schema also exports non-table helpers; they cannot participate in FK cascades.
    }
  }
  return tables;
}

const schemaTables = discoverSchemaTables();
const schemaTableByObject = new Map<unknown, SchemaTableInfo>(
  schemaTables.map((entry) => [entry.table, entry])
);
const selectedTableAliases = new Map<unknown, string>();
for (const [key, entry] of Object.entries(TABLE_MAP)) {
  if (!selectedTableAliases.has(entry.table)) selectedTableAliases.set(entry.table, key);
}

const cascadeRelations = new Map<string, CascadeRelation[]>();
for (const child of schemaTables) {
  let config: ReturnType<typeof getTableConfig>;
  try {
    config = getTableConfig(child.table);
  } catch {
    continue;
  }
  for (const foreignKey of config.foreignKeys) {
    if (foreignKey.onDelete !== "cascade") continue;
    const reference = foreignKey.reference();
    const parent = schemaTableByObject.get(reference.foreignTable);
    if (!parent) continue;
    const childColumnKeys = reference.columns.map((column) =>
      Object.keys(child.columns).find((key) => child.columns[key] === column)
    );
    const parentColumnKeys = reference.foreignColumns.map((column) =>
      Object.keys(parent.columns).find((key) => parent.columns[key] === column)
    );
    if (childColumnKeys.some((key) => !key) || parentColumnKeys.some((key) => !key)) continue;
    const relations = cascadeRelations.get(parent.key) ?? [];
    relations.push({
      child,
      childColumnKeys: childColumnKeys as string[],
      parentColumnKeys: parentColumnKeys as string[],
    });
    cascadeRelations.set(parent.key, relations);
  }
}

export class ContactHasClosingsError extends Error {
  constructor() {
    super("Hay clientes con cierres registrados y no se pueden borrar. Archívalos, o incluye también «Cierres».");
    this.name = "ContactHasClosingsError";
  }
}

export class CrossOrganizationCascadeError extends Error {
  constructor() {
    super("La selección afectaría registros de otra organización; no se borró ningún dato.");
    this.name = "CrossOrganizationCascadeError";
  }
}

export class CleanupSnapshotTooLargeError extends Error {
  constructor() {
    super("El respaldo excede el límite seguro de 128 MiB. No se borró ningún dato.");
    this.name = "CleanupSnapshotTooLargeError";
  }
}

/** Re-encrypts legacy backup payloads before any authenticated read/use. */
export async function sealLegacyCleanupBackups(organizationId: string): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    const legacy = await tx
      .select()
      .from(schema.dataCleanupBackup)
      .where(and(
        eq(schema.dataCleanupBackup.organizationId, organizationId),
        isNull(schema.dataCleanupBackup.recordsCiphertext)
      ));
    for (const backup of legacy) {
      const serialized = JSON.stringify(backup.records, (_key, value) =>
        typeof value === "bigint" ? { __crmType: "bigint", value: value.toString() } : value
      ) ?? "{}";
      const encrypted = encryptSecret(serialized);
      await tx
        .update(schema.dataCleanupBackup)
        .set({
          records: {},
          recordsCiphertext: encrypted.cipher,
          recordsIv: encrypted.iv,
          recordsTag: encrypted.tag,
        })
        .where(and(
          eq(schema.dataCleanupBackup.organizationId, organizationId),
          eq(schema.dataCleanupBackup.id, backup.id)
        ));
    }
  });
}

const cleanupWorkerGlobal = globalThis as typeof globalThis & {
  __lumarkCleanupBackupPruner?: ReturnType<typeof setInterval>;
};

/** Removes expired encrypted payloads regularly on the long-lived Node server. */
export async function startCleanupBackupPruner(): Promise<void> {
  if (cleanupWorkerGlobal.__lumarkCleanupBackupPruner) return;
  const prune = async () => {
    await getDb().delete(schema.dataCleanupBackup).where(lt(schema.dataCleanupBackup.expiresAt, new Date()));
  };
  const timer = setInterval(() => {
    void prune().catch((error) => console.error("[data-cleanup] no se pudieron purgar respaldos expirados:", error));
  }, 60 * 60 * 1000);
  timer.unref?.();
  cleanupWorkerGlobal.__lumarkCleanupBackupPruner = timer;
  await prune().catch((error) => console.error("[data-cleanup] purga inicial de respaldos falló; se reintentará:", error));
}

export type CleanupPlan = {
  records: Record<string, unknown[]>;
  directCounts: Record<string, number>;
  cascadeCounts: Record<string, number>;
  totalCount: number;
};

/** Tras borrar pagos, cada cobro vuelve a decir lo que de verdad tiene pagado. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function recalculateCharges(tx: any, organizationId: string): Promise<void> {
  await tx.execute(sql`
    update charge c set paid_amount = p.paid, updated_at = now(),
      status = case when c.status = 'cancelado' then 'cancelado' when p.paid >= c.total_amount then 'pagado' when p.paid > 0 then 'parcial' else 'pendiente' end
    from (select k.id, least(k.total_amount, coalesce(sum(m.monto), 0)) as paid from charge k
      left join payment m on m.charge_id = k.id and m.organization_id = k.organization_id
      where k.organization_id = ${organizationId} group by k.id, k.total_amount) p
    where p.id = c.id and c.organization_id = ${organizationId} and c.paid_amount <> p.paid`);
}

/** Filas elegidas directamente, bajo la clave de `TABLE_MAP` de su tabla. */
export type CleanupSelection = Record<string, Record<string, unknown>[]>;

/** Captura las filas del rango de fechas y todos sus descendientes por cascada. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function buildCleanupPlan(tx: any, organizationId: string, tables: string[], start: Date | null, end: Date | null): Promise<CleanupPlan> {
  const selection: CleanupSelection = {};
  for (const tableKey of tables) {
    const mapping = TABLE_MAP[tableKey]!;
    const where = and(
      scoped(mapping.orgColumn, organizationId),
      start ? gte(mapping.dateColumn, start) : undefined,
      end ? lte(mapping.dateColumn, end) : undefined
    );
    selection[tableKey] = await tx.select().from(mapping.table).where(where) as Record<string, unknown>[];
  }
  return expandCleanupSelection(tx, organizationId, selection);
}

/**
 * Añade a las filas elegidas todos sus descendientes ON DELETE CASCADE usando
 * las claves foráneas declaradas en el esquema. Los descendientes no respetan
 * ningún filtro porque la cascada los borrará de cualquier modo.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function expandCleanupSelection(tx: any, organizationId: string, selection: CleanupSelection): Promise<CleanupPlan> {
  const rowsByTable = new Map<string, Map<string, Record<string, unknown>>>();
  const directKeys = new Map<string, Set<string>>();
  const directCounts: Record<string, number> = {};
  const pending = new Map<string, { info: SchemaTableInfo; rows: Record<string, unknown>[] }>();

  const keyForRow = (row: Record<string, unknown>): string => {
    if (typeof row.id === "string") return row.id;
    return JSON.stringify(row, (_key, value) => typeof value === "bigint" ? `${value}n` : value);
  };

  const enqueue = (info: SchemaTableInfo, row: Record<string, unknown>, outputKey: string, direct: boolean) => {
    const rowKey = keyForRow(row);
    const tableRows = rowsByTable.get(outputKey) ?? new Map<string, Record<string, unknown>>();
    const isNew = !tableRows.has(rowKey);
    tableRows.set(rowKey, row);
    rowsByTable.set(outputKey, tableRows);
    if (direct) {
      const keys = directKeys.get(outputKey) ?? new Set<string>();
      keys.add(rowKey);
      directKeys.set(outputKey, keys);
    }
    if (isNew) {
      const queued = pending.get(info.key) ?? { info, rows: [] };
      queued.rows.push(row);
      pending.set(info.key, queued);
    }
  };

  for (const [tableKey, selected] of Object.entries(selection)) {
    const info = schemaTableByObject.get(TABLE_MAP[tableKey]!.table);
    if (!info) throw new Error(`Tabla de limpieza no está en el esquema: ${tableKey}`);
    directCounts[tableKey] = selected.length;
    for (const row of selected) enqueue(info, row, tableKey, true);
  }

  while (pending.size > 0) {
    const current = [...pending.values()];
    pending.clear();
    for (const { info: parent, rows } of current) {
      for (const relation of cascadeRelations.get(parent.key) ?? []) {
        for (let offset = 0; offset < rows.length; offset += 100) {
          const chunk = rows.slice(offset, offset + 100);
          const predicates = chunk.flatMap((parentRow) => {
            const pairs = relation.childColumnKeys.map((childKey, index) => {
              const parentValue = parentRow[relation.parentColumnKeys[index]!];
              return parentValue === null || parentValue === undefined
                ? undefined
                : eq(relation.child.columns[childKey], parentValue);
            });
            if (pairs.some((pair) => !pair)) return [];
            return [and(...pairs)];
          });
          if (predicates.length === 0) continue;
          const matches = await tx.select().from(relation.child.table).where(or(...predicates)) as Record<string, unknown>[];
          for (const row of matches) {
            if (!relation.child.organizationKey || row[relation.child.organizationKey] !== organizationId) {
              throw new CrossOrganizationCascadeError();
            }
            const outputKey = selectedTableAliases.get(relation.child.table) ?? relation.child.key;
            enqueue(relation.child, row, outputKey, false);
          }
        }
      }
    }
  }

  // Un cierre dice a quién se le vendió: su cliente no se borra mientras el cierre siga.
  const contactIds = [...(rowsByTable.get("contacts")?.keys() ?? [])];
  const closingIds = rowsByTable.get("closings");
  for (let offset = 0; offset < contactIds.length; offset += 500) {
    const kept = await tx.select({ id: schema.closing.id }).from(schema.closing)
      .where(scoped(schema.closing.organizationId, organizationId, inArray(schema.closing.contactId, contactIds.slice(offset, offset + 500)))) as { id: string }[];
    if (kept.some((row) => !closingIds?.has(row.id))) throw new ContactHasClosingsError();
  }

  const records = Object.fromEntries(
    [...rowsByTable].map(([tableKey, values]) => [tableKey, [...values.values()]])
  ) as Record<string, unknown[]>;
  const cascadeCounts: Record<string, number> = {};
  let totalCount = 0;
  for (const [tableKey, values] of rowsByTable) {
    totalCount += values.size;
    const cascadeCount = values.size - (directKeys.get(tableKey)?.size ?? 0);
    if (cascadeCount > 0) cascadeCounts[tableKey] = cascadeCount;
  }
  return { records, directCounts, cascadeCounts, totalCount };
}

/** Guarda la copia cifrada (7 días) en la misma transacción que hará el borrado. */
export async function insertCleanupBackup(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  input: { organizationId: string; requestedBy: string; scope: unknown; plan: CleanupPlan; fileArchive: CleanupFileArchive }
): Promise<string> {
  await tx.delete(schema.dataCleanupBackup).where(and(
    eq(schema.dataCleanupBackup.organizationId, input.organizationId),
    lt(schema.dataCleanupBackup.expiresAt, new Date())
  ));
  const serialized = JSON.stringify(input.plan.records, (_key, value) =>
    typeof value === "bigint" ? { __crmType: "bigint", value: value.toString() } : value
  ) ?? "{}";
  if (Buffer.byteLength(serialized, "utf8") > 128 * 1024 * 1024) {
    throw new CleanupSnapshotTooLargeError();
  }
  const encrypted = encryptSecret(serialized);
  const id = newId("dataCleanupBackup");
  await tx.insert(schema.dataCleanupBackup).values({
    id,
    organizationId: input.organizationId,
    requestedBy: input.requestedBy,
    scope: input.scope,
    records: {},
    recordsCiphertext: encrypted.cipher,
    recordsIv: encrypted.iv,
    recordsTag: encrypted.tag,
    filesCiphertext: input.fileArchive.ciphertext,
    filesIv: input.fileArchive.iv,
    filesTag: input.fileArchive.tag,
    filesManifest: input.fileArchive.manifest,
    recordCount: input.plan.totalCount,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });
  return id;
}

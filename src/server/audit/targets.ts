import { eq, getTableColumns } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { moduloInsumosMaterial } from "@/lib/modulo-insumos/schema";

type Row = Record<string, unknown>;
export type AuditTarget = { id: string; read: () => Promise<Row | null> };

/** Rutas cuyo registro se compara antes y después. El último tramo variable es el id. */
const RECORDS: Array<[RegExp, PgTable]> = [
  [/^contacts\/([^/]+)$/, schema.contact],
  [/^conversations\/([^/]+)$/, schema.conversation],
  [/^quotes\/([^/]+)(?:\/status)?$/, schema.quote],
  [/^projects\/([^/]+)(?:\/(?:status|transition))?$/, schema.project],
  [/^projects\/[^/]+\/tasks\/([^/]+)(?:\/step)?$/, schema.projectTask],
  [/^projects\/[^/]+\/items\/([^/]+)$/, schema.projectItem],
  [/^project-templates\/([^/]+)$/, schema.projectTemplate],
  [/^tareas\/([^/]+)$/, schema.caltodoTask],
  [/^recordatorios\/([^/]+)(?:\/estado)?$/, schema.reminder],
  [/^publicaciones\/([^/]+)(?:\/(?:cancelar|reintentar))?$/, schema.socialPost],
  [/^bookings\/([^/]+)$/, schema.booking],
  [/^catalog\/([^/]+)$/, schema.catalogProduct],
  [/^ofertas\/([^/]+)$/, schema.propertyOffer],
  [/^cierres\/([^/]+)$/, schema.closing],
  [/^expedientes\/([^/]+)$/, schema.expediente],
  [/^contratos\/([^/]+)$/, schema.contractDocument],
  [/^rentas\/contratos\/([^/]+)$/, schema.rentalContract],
  [/^debts\/([^/]+)$/, schema.companyDebt],
  [/^finances\/goals\/([^/]+)$/, schema.financialGoal],
  [/^suppliers\/([^/]+)$/, schema.supplier],
  [/^suppliers\/[^/]+\/services\/([^/]+)$/, schema.supplierService],
  [/^branches\/([^/]+)$/, schema.branch],
  [/^modulo-insumos\/insumos\/([^/]+)$/, moduloInsumosMaterial],
  [/^pipeline\/leads\/([^/]+)$/, schema.lead],
  [/^pipeline\/stages\/([^/]+)$/, schema.pipelineStage],
  [/^commercial\/campaigns\/([^/]+)$/, schema.campaign],
  [/^commercial\/service-costs\/([^/]+)$/, schema.serviceCost],
  [/^service-orders\/([^/]+)$/, schema.serviceOrder],
  [/^kb\/([^/]+)$/, schema.kbEntry],
];

export function auditTarget(path: string, organizationId: string): AuditTarget | null {
  for (const [pattern, table] of RECORDS) {
    const id = pattern.exec(path)?.[1];
    if (!id) continue;
    const columns = getTableColumns(table) as unknown as { id: PgColumn; organizationId: PgColumn };
    return {
      id,
      read: async () => {
        const [row] = await getDb().select().from(table).where(scoped(columns.organizationId, organizationId, eq(columns.id, id))).limit(1);
        return (row as Row | undefined) ?? null;
      },
    };
  }
  if (path === "settings/team") {
    // El rol de cada persona, por nombre: así se ve quién ganó o perdió permisos.
    return {
      id: "equipo",
      read: async () => {
        const rows = await getDb().select({ name: schema.user.name, role: schema.member.role }).from(schema.member)
          .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
          .where(scoped(schema.member.organizationId, organizationId));
        return Object.fromEntries(rows.map((row) => [row.name, row.role]));
      },
    };
  }
  return null;
}

/** Cómo se llama un registro, para leerlo sin abrirlo. */
export function rowLabel(row: Row | null | undefined): string | null {
  if (!row) return null;
  for (const key of ["name", "title", "quoteNumber", "code", "folio", "service", "description", "descripcion", "concept"]) {
    if (typeof row[key] === "string" && row[key]) return (row[key] as string).slice(0, 255);
  }
  return null;
}

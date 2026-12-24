import { alias } from "drizzle-orm/pg-core";
import { and, desc, eq, ne, or, sql, type SQL } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { SpreadsheetContent, SpreadsheetFile, SpreadsheetSummary, SpreadsheetVisibility } from "@/lib/spreadsheet/model";
import { advisorId } from "@/server/auth/advisor-scope";

const { spreadsheet } = schema;
const owner = alias(schema.user, "spreadsheet_owner");
const editor = alias(schema.user, "spreadsheet_editor");
type Access = "view" | "edit" | "manage";

/** Administración abre todo. Un asesor, lo suyo y lo que se compartió con el equipo. */
function reachable(session: SessionContext, access: Access, id?: string): SQL {
  const advisor = advisorId(session);
  const shared = access === "view" ? ne(spreadsheet.visibility, "private") : access === "edit" ? eq(spreadsheet.visibility, "team_edit") : undefined;
  return scoped(spreadsheet.organizationId, session.organizationId,
    id ? eq(spreadsheet.id, id) : undefined,
    advisor ? or(eq(spreadsheet.createdBy, advisor), shared) : undefined);
}

const summaryColumns = {
  id: spreadsheet.id, name: spreadsheet.name, visibility: spreadsheet.visibility, ownerId: spreadsheet.createdBy, updatedAt: spreadsheet.updatedAt,
  ownerName: owner.name, updatedByName: editor.name,
  sheets: sql<string[]>`jsonb_path_query_array(${spreadsheet.content}, '$.sheets[*].name')`,
};

function toSummary(session: SessionContext, row: Omit<SpreadsheetSummary, "updatedAt" | "canEdit" | "canManage"> & { updatedAt: Date }): SpreadsheetSummary {
  const advisor = advisorId(session);
  const canManage = !advisor || row.ownerId === advisor;
  return { ...row, updatedAt: row.updatedAt.toISOString(), canManage, canEdit: canManage || row.visibility === "team_edit" };
}

export async function listSpreadsheets(session: SessionContext): Promise<SpreadsheetSummary[]> {
  const rows = await getDb().select(summaryColumns).from(spreadsheet)
    .leftJoin(owner, eq(owner.id, spreadsheet.createdBy)).leftJoin(editor, eq(editor.id, spreadsheet.updatedBy))
    .where(reachable(session, "view")).orderBy(desc(spreadsheet.updatedAt)).limit(500);
  return rows.map((row) => toSummary(session, row));
}

export async function getSpreadsheet(session: SessionContext, id: string): Promise<SpreadsheetFile | null> {
  const [row] = await getDb().select({ ...summaryColumns, version: spreadsheet.version, content: spreadsheet.content }).from(spreadsheet)
    .leftJoin(owner, eq(owner.id, spreadsheet.createdBy)).leftJoin(editor, eq(editor.id, spreadsheet.updatedBy))
    .where(reachable(session, "view", id)).limit(1);
  if (!row) return null;
  const { version, content, ...summary } = row;
  return { ...toSummary(session, summary), version, content };
}

export async function createSpreadsheet(session: SessionContext, input: { name: string; content: SpreadsheetContent }): Promise<string> {
  const id = newId("spreadsheet");
  await getDb().insert(spreadsheet).values({ id, organizationId: session.organizationId, createdBy: session.userId, updatedBy: session.userId, ...input });
  return id;
}

export type SaveResult = { status: "saved"; version: number } | { status: "conflict"; editor: string | null } | { status: "read_only" } | { status: "missing" };

/** Guarda solo si nadie guardó después de la versión que la persona tenía abierta. */
export async function saveSpreadsheet(session: SessionContext, id: string, input: { version: number; name: string; content: SpreadsheetContent }): Promise<SaveResult> {
  const { version, ...values } = input;
  const [saved] = await getDb().update(spreadsheet)
    .set({ ...values, version: sql`${spreadsheet.version} + 1`, updatedBy: session.userId, updatedAt: new Date() })
    .where(and(reachable(session, "edit", id), eq(spreadsheet.version, version)))
    .returning({ version: spreadsheet.version });
  if (saved) return { status: "saved", version: saved.version };
  const current = await getSpreadsheet(session, id);
  if (!current) return { status: "missing" };
  return current.canEdit ? { status: "conflict", editor: current.updatedByName } : { status: "read_only" };
}

/** Compartir y borrar: quien la creó o administración. */
export async function shareSpreadsheet(session: SessionContext, id: string, visibility: SpreadsheetVisibility): Promise<boolean> {
  const rows = await getDb().update(spreadsheet).set({ visibility }).where(reachable(session, "manage", id)).returning({ id: spreadsheet.id });
  return rows.length > 0;
}

export async function deleteSpreadsheet(session: SessionContext, id: string): Promise<boolean> {
  const rows = await getDb().delete(spreadsheet).where(reachable(session, "manage", id)).returning({ id: spreadsheet.id });
  return rows.length > 0;
}

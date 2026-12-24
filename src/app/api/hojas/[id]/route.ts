import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { SHEET_LIMITS, spreadsheetContentSchema, VISIBILITIES } from "@/lib/spreadsheet/model";
import { tooLarge } from "@/server/spreadsheets/body";
import { deleteSpreadsheet, getSpreadsheet, saveSpreadsheet, shareSpreadsheet } from "@/server/spreadsheets/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => apiError(404, "not_found", "El archivo ya no existe o no lo tienes compartido.");

const saveSchema = z.object({ version: z.number().int().min(1), name: z.string().trim().min(1).max(SHEET_LIMITS.name), content: spreadsheetContentSchema });
const shareSchema = z.object({ visibility: z.enum(VISIBILITIES) });

export const GET = withPermission("spreadsheets:access", async (session, _req: Request, ctx: Ctx) => {
  const file = await getSpreadsheet(session, (await ctx.params).id);
  return file ? Response.json({ file }) : missing();
});

export const PUT = withPermission("spreadsheets:access", async (session, req: Request, ctx: Ctx) => {
  const rejected = tooLarge(req);
  if (rejected) return rejected;
  const body = await parseBody(req, saveSchema);
  if (!body.ok) return body.response;
  const result = await saveSpreadsheet(session, (await ctx.params).id, body.data);
  if (result.status === "saved") return Response.json({ version: result.version });
  if (result.status === "conflict") return apiError(409, "conflict", `${result.editor ?? "Otra persona"} guardó cambios mientras editabas.`);
  if (result.status === "read_only") return apiError(403, "read_only", "Este archivo está compartido solo para ver.");
  return missing();
});

export const PATCH = withPermission("spreadsheets:access", async (session, req: Request, ctx: Ctx) => {
  const body = await parseBody(req, shareSchema);
  if (!body.ok) return body.response;
  return (await shareSpreadsheet(session, (await ctx.params).id, body.data.visibility)) ? Response.json({ ok: true }) : missing();
});

export const DELETE = withPermission("spreadsheets:access", async (session, _req: Request, ctx: Ctx) => {
  return (await deleteSpreadsheet(session, (await ctx.params).id)) ? Response.json({ ok: true }) : missing();
});

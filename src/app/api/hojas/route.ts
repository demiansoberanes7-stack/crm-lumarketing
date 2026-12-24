import { z } from "zod";
import { parseBody, withPermission } from "@/lib/api";
import { SHEET_LIMITS, spreadsheetContentSchema } from "@/lib/spreadsheet/model";
import { tooLarge } from "@/server/spreadsheets/body";
import { createSpreadsheet, listSpreadsheets } from "@/server/spreadsheets/service";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().trim().min(1).max(SHEET_LIMITS.name), content: spreadsheetContentSchema });

export const GET = withPermission("spreadsheets:access", async (session) => Response.json({ files: await listSpreadsheets(session) }));

export const POST = withPermission("spreadsheets:access", async (session, req: Request) => {
  const rejected = tooLarge(req);
  if (rejected) return rejected;
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  return Response.json({ id: await createSpreadsheet(session, body.data) }, { status: 201 });
});

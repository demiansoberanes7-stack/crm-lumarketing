import { z } from "zod";
import { CURRENCIES } from "@/lib/money";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { parseBody, withPermission, apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { partyError } from "@/server/party";
export const POST = withPermission("finances:access", async (session, req: Request) => {
  const body = await parseBody(req, z.object({ concept: z.string().trim().min(1).max(255), contactId: z.string().nullable().optional(), supplierId: z.string().nullable().optional(), totalAmount: z.number().int().positive().max(2000000000), currency: z.enum(CURRENCIES).optional(), dueDate: z.string().datetime().optional() }));
  if (!body.ok) return body.response;
  const tooLong = textOverLimit([
    { label: "El concepto", value: body.data.concept, max: PDF_TEXT_LIMITS.financeConcept },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  const invalid = await partyError(session, body.data);
  if (invalid) return invalid;
  const id = newId("charge");
  await getDb().insert(schema.charge).values({ id, organizationId: session.organizationId, ...body.data, dueDate: body.data.dueDate ? new Date(body.data.dueDate) : null, status: "pendiente" });
  return Response.json({ id }, { status: 201 });
});

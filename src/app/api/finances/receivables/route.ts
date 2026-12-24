import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { parseBody, withPermission, apiError } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { validContact } from "@/server/finances/report";
export const POST = withPermission("finances:access", async (session, req: Request) => {
  const body = await parseBody(req, z.object({ concept: z.string().trim().min(1).max(255), contactId: z.string().nullable().optional(), totalAmount: z.number().int().positive().max(2000000000), dueDate: z.string().datetime().optional() }));
  if (!body.ok) return body.response;
  const tooLong = textOverLimit([
    { label: "El concepto", value: body.data.concept, max: PDF_TEXT_LIMITS.financeConcept },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);
  if (body.data.contactId && !await validContact(session.organizationId, body.data.contactId)) return apiError(422, "invalid_contact", "Contacto no válido");
  const id = newId("charge");
  await getDb().insert(schema.charge).values({ id, organizationId: session.organizationId, ...body.data, dueDate: body.data.dueDate ? new Date(body.data.dueDate) : null, status: "pendiente" });
  return Response.json({ id }, { status: 201 });
});

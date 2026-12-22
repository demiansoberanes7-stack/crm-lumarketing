import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getContactById } from "@/server/contacts";
import {
  createLeadForContact,
  dispatchLeadCreatedEffects,
  LeadCreationError,
  type CreateLeadForContactInput,
} from "@/server/inbox/lead-activity";
import { canAccessContact, isAdminRole, resolveAssignmentTarget } from "@/server/pipeline-inmobiliario/access";
import { PipelineInmobiliarioError, validatePipelineCreation } from "@/server/pipeline-inmobiliario/service";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  contactId: z.string().min(1).max(255),
  stageId: z.string().min(1).max(255).optional(),
  pipelineKey: z.enum(["general", "inmobiliario"]).optional(),
  propertyId: z.string().min(1).max(255).nullable().optional(),
  advisorUserId: z.string().min(1).max(255).nullable().optional(),
  email: z.string().trim().email().max(255).nullable().optional(),
  amountCents: z.number().int().min(0).max(1_000_000_000_00).nullable().optional(),
  currency: z.enum(["MXN", "USD"]).nullable().optional(),
});

export const POST = withPermission("prospectos", "create",async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const contact = await getContactById(session.organizationId, body.data.contactId);
  if (!contact) {
    return apiError(422, "invalid_contact", "El contacto no existe en esta organización.");
  }

  if (!isAdminRole(session.role) && !(await canAccessContact(session, contact.id))) {
    return apiError(404, "not_found", "Contacto no encontrado");
  }

  let pipeline: Awaited<ReturnType<typeof validatePipelineCreation>>;
  let advisor: Awaited<ReturnType<typeof resolveAssignmentTarget>>;
  try {
    pipeline = await validatePipelineCreation({
      organizationId: session.organizationId,
      stageId: body.data.stageId,
      pipelineKey: body.data.pipelineKey,
      propertyId: body.data.propertyId,
    });
    advisor = await resolveAssignmentTarget({
      session,
      requestedUserId: body.data.advisorUserId,
    });
  } catch (error) {
    if (error instanceof PipelineInmobiliarioError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
  if (!advisor.ok) {
    return apiError(advisor.code === "member_not_found" ? 422 : 403, advisor.code, advisor.message);
  }

  const leadInput: CreateLeadForContactInput = {
    organizationId: session.organizationId,
    contactId: body.data.contactId,
    stageId: pipeline.stageId,
    pipelineKey: pipeline.pipelineKey,
    propertyId: pipeline.propertyId,
    assignedUserId: advisor.userId,
    assignedByUserId: session.userId,
    amountCents: body.data.amountCents,
    currency: body.data.currency,
    source: "dueno",
    actorUserId: session.userId,
  };

  let created: Awaited<ReturnType<typeof createLeadForContact>>;
  try {
    created = await getDb().transaction(async (tx) => {
      if (body.data.email !== undefined) {
        await tx
          .update(schema.contact)
          .set({ email: body.data.email?.trim() || null, updatedAt: new Date() })
          .where(
            scoped(
              schema.contact.organizationId,
              session.organizationId,
              eq(schema.contact.id, body.data.contactId)
            )
          );
      }
      const lead = await createLeadForContact({
        ...leadInput,
        executor: tx,
        deferSideEffects: true,
      });
      if (!lead) {
        throw new PipelineInmobiliarioError(
          422,
          "no_open_stages",
          "No hay etapas abiertas para crear el prospecto."
        );
      }
      return lead;
    });
  } catch (error) {
    if (error instanceof LeadCreationError) {
      return apiError(422, error.code, error.message);
    }
    if (error instanceof PipelineInmobiliarioError) {
      return apiError(error.status, error.code, error.message);
    }
    throw error;
  }
  if (!created) {
    return apiError(422, "no_open_stages", "No hay etapas abiertas para crear el prospecto.");
  }

  await dispatchLeadCreatedEffects(leadInput, created);
  return Response.json({ lead: created }, { status: 201 });
});

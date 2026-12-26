import { z } from "zod";
import { apiError, parseBody, withPermission } from "@/lib/api";
import { buildContractDocx } from "@/server/contratos/export";
import { buildContratoColaboracion, buildContratoCorretaje, type DatosContratoCorretaje } from "@/server/contratos/plantilla-corretaje";
import { getBusinessSettings } from "@/server/business-settings";
import { withTenantContractFields } from "@/server/contratos/tenant-fields";
import { WORD_TEMPLATE_ID } from "@/lib/contract-word";
import { fillWord, readWordTemplate } from "@/server/contratos/word-templates";
import { getDb, schema as dbSchema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { eq } from "drizzle-orm";
import { canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

const schema = z.object({
  campos: z.record(z.string(), z.string().max(2000)).refine((value) => Object.keys(value).length <= 60, "Demasiados campos en el contrato"),
  nombre: z.string().trim().max(120).optional(),
  contactId: z.string().max(255).nullable().optional(),
  template: z.union([z.enum(["corretaje", "colaboracion"]), z.string().regex(WORD_TEMPLATE_ID)]).default("corretaje"),
});

function filename(value: string | undefined): string {
  return (value || "contrato").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "contrato";
}

export const POST = withPermission("contratos:access", async (session, req: Request) => {
  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;
  if (body.data.contactId || !canManageTeam(session.role)) {
    if (!body.data.contactId) return apiError(403, "forbidden", "Vincula el contrato a uno de tus clientes asignados.");
    const [contact] = await getDb().select({ id: dbSchema.contact.id }).from(dbSchema.contact)
      .where(scoped(dbSchema.contact.organizationId, session.organizationId,
        eq(dbSchema.contact.id, body.data.contactId),
        canManageTeam(session.role) ? undefined : eq(dbSchema.contact.assignedUserId, session.userId)))
      .limit(1);
    if (!contact) return apiError(404, "not_found", "Cliente no encontrado o no asignado a ti.");
  }
  const tenantFields = withTenantContractFields(body.data.campos, await getBusinessSettings(session.organizationId));
  let bytes: Uint8Array;
  if (WORD_TEMPLATE_ID.test(body.data.template)) {
    const template = await readWordTemplate(session.organizationId, body.data.template);
    if (!template) return apiError(404, "not_found", "Ese contrato ya no está cargado. Elige otra plantilla.");
    bytes = fillWord(template, tenantFields);
  } else {
    const contract = body.data.template === "colaboracion"
      ? buildContratoColaboracion(tenantFields as DatosContratoCorretaje)
      : buildContratoCorretaje(tenantFields as DatosContratoCorretaje);
    bytes = buildContractDocx(contract, "letter");
  }
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="contrato-${filename(body.data.nombre)}.docx"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
});

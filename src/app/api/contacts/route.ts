import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import {
  authorizeContact,
  authorizeResource,
  authorizationScope,
} from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";
import { normalizeContactPhone } from "@/lib/contact-creation-validation";
import {
  createContact,
  listContacts,
  type ContactListFilters,
  type ContactReadScope,
} from "@/modules/contacts/public";
import { contactCreateStatus } from "@/modules/contacts/presentation/contact-http";

export const dynamic = "force-dynamic";

export const GET = withBusinessContext("contacts:access", async (tenant, req: Request) => {
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  const stage = url.searchParams.get("stage")?.trim();
  const assignedUserId = url.searchParams.get("assignedUserId")?.trim();
  const contactId = url.searchParams.get("contactId")?.trim();
  // `won=1` conserva su contrato histórico, pero ahora lee la marca sticky del
  // contacto: archivar o quitar una oportunidad del Pipeline no elimina al cliente.
  const estadoParam = url.searchParams.get("estado");
  const soloClientes =
    estadoParam === "cliente" || url.searchParams.get("won") === "1";
  const soloProspectos = estadoParam === "prospecto";
  const customerStatus = ["activo", "pausado", "cerrado", "perdido"].includes(estadoParam ?? "") ? estadoParam : null;
  const includeArchived = url.searchParams.get("archived") === "true";
  const onlyDrafts = url.searchParams.get("draft") === "true";

  const scope = authorizationScope(tenant, "contacts:read");
  if (scope.mode === "denied") {
    return apiError(403, "forbidden", "No tienes permiso para consultar contactos");
  }
  const readScope: ContactReadScope =
    scope.mode === "all"
      ? { mode: "all" }
      : { mode: "assigned", userId: tenant.userId };
  const filters: Omit<ContactListFilters, "readScope"> = {
    q,
    stage,
    assignedUserId,
    contactId,
    soloClientes,
    soloProspectos,
    customerStatus,
    includeArchived,
    onlyDrafts,
  };

  const contacts = await listContacts(tenant, filters, readScope);
  return Response.json({ contacts });
});

const createSchema = z.object({
  name: z.string().trim().max(120).optional(),
  /**
   * EXIGE código de país. Un número local crearía un contacto que jamás casaría
   * con los mensajes entrantes —Meta siempre manda la identidad completa— y el
   * dueño acabaría con dos fichas de la misma persona. No se asume un país:
   * diez dígitos son válidos en varios, y asumir mal produce un número
   * silenciosamente equivocado.
   */
  phone: z.string().trim().transform(normalizeContactPhone).optional(),
  notes: z.string().max(4000).optional(),
  source: z
    .enum(["anuncio", "organico", "referido", "conocido", "compra", "otro"])
    .optional(),
  referredByContactId: z.string().min(1).nullable().optional(),
  /** Alta desde la cartera Clientes: se conserva aunque su lead se archive. */
  isCustomer: z.boolean().optional(),
  /** Guarda una ficha incompleta sin teléfono ni lead; se completa desde Clientes. */
  draft: z.boolean().optional(),
  /** Cómo se contactó; el detalle (la red) lo resuelve `normalizeMedium`. */
  medium: z.unknown().optional(),
  mediumDetail: z.unknown().optional(),
  /** Etapa inicial del lead; si no viene, la primera abierta del tablero. */
  stageId: z.string().min(1).optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
}).superRefine((body, ctx) => {
  if (!body.draft && !body.name) {
    ctx.addIssue({ code: "custom", path: ["name"], message: "Captura el nombre del cliente." });
  }
});

export const POST = withBusinessContext("contacts:access", async (tenant, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const writeScope = authorizationScope(tenant, "contacts:write");
  if (body.data.assignedUserId !== undefined) {
    const assignment = authorizeResource(tenant, {
      permission: "contacts:write",
      resource: { organizationId: tenant.organizationId, assignedUserId: body.data.assignedUserId },
      managersOnly: writeScope.mode !== "all",
      deniedMessage: "No puedes asignar clientes a otro asesor.",
    });
    if (!assignment.allowed) {
      return apiError(403, "forbidden", assignment.message);
    }
  }
  const assignedUserId = writeScope.mode === "all"
    ? body.data.assignedUserId
    : tenant.userId;
  const creation = authorizeContact(tenant, "create", {
    organizationId: tenant.organizationId,
    assignedUserId,
  });
  if (!creation.allowed) {
    return apiError(403, "forbidden", creation.message);
  }

  // Toda la alta (lead + webhook + normalización) vive en el caso de uso para
  // que la UI y el MCP creen contactos idénticos; aquí solo se traduce a HTTP.
  const { draft, ...contactInput } = body.data;
  const result = await createContact(tenant, {
    ...contactInput,
    assignedUserId,
    phone: contactInput.phone ?? "",
    isDraft: draft,
  });
  if (!result.ok) {
    return Response.json(
      {
        error: { code: result.code, message: result.message },
        ...(result.contact ? { contact: result.contact } : {}),
      },
      { status: contactCreateStatus(result.code) }
    );
  }
  return Response.json(
      { contact: result.contact, lead: result.lead, draft: Boolean(result.draft) },
    { status: 201 }
  );
});

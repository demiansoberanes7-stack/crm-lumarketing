import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { parseCsv } from "@/lib/csv";
import { authorizeResource } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";
import { importContacts } from "@/modules/contacts/public";

export const dynamic = "force-dynamic";

const importSchema = z.object({
  csv: z.string().min(1, "CSV vacío").max(2_000_000, "Archivo demasiado grande (máx 2 MB)"),
});

export const POST = withBusinessContext("contacts:access", async (tenant, req: Request) => {
  const access = authorizeResource(tenant, {
    permission: "contacts:write",
    resource: { organizationId: tenant.organizationId },
    managersOnly: true,
    deniedMessage: "Solo administración puede importar clientes.",
  });
  if (!access.allowed) return apiError(403, "forbidden", access.message);
  const parsed = await parseBody(req, importSchema);
  if (!parsed.ok) return parsed.response;

  const rows = parseCsv(parsed.data.csv);
  if (rows.length === 0) {
    return apiError(422, "empty_csv", "El archivo no tiene filas de datos");
  }
  if (rows.length > 2000) {
    return apiError(422, "too_many_rows", "Máximo 2000 contactos por importación");
  }

  const result = await importContacts(tenant, rows);
  return Response.json(result);
});

import { apiError } from "@/lib/api";
import { csvBlob, stringifyCsv } from "@/lib/csv";
import { authorizeResource } from "@/lib/auth/resource-access";
import { withBusinessContext } from "@/lib/tenant/request-context";
import { exportContacts } from "@/modules/contacts/public";

export const dynamic = "force-dynamic";

export const GET = withBusinessContext("contacts:access", async (tenant, req: Request) => {
  const access = authorizeResource(tenant, {
    permission: "contacts:read",
    resource: { organizationId: tenant.organizationId },
    managersOnly: true,
    deniedMessage: "Solo administración puede exportar clientes.",
  });
  if (!access.allowed) return apiError(403, "forbidden", access.message);
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? undefined;
  const stage = url.searchParams.get("stage")?.trim() ?? undefined;
  // Mismo filtro persistente que la lista de Clientes.
  const soloClientes = url.searchParams.get("won") === "1";
  const includeArchived = url.searchParams.get("archived") === "true";

  const contacts = await exportContacts(tenant, { q, stage, soloClientes, includeArchived });
  const csv = stringifyCsv(contacts, [
    "nombre",
    "telefono",
    "notas",
    "etapa",
    "fuente",
    "producto_compra",
    "fecha_compra",
    "monto_compra",
    "medio",
    "archivado",
    "creado",
  ]);

  return new Response(csvBlob(csv), {
    headers: {
      "Content-Type": "text/csv;charset=utf-8",
      "Content-Disposition": `attachment; filename="clientes-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});

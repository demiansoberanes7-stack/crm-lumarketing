import { z } from "zod";
import { PDF_TEXT_LIMITS, textOverLimit } from "@/lib/pdf-text-limits";
import { eq } from "drizzle-orm";
import { apiError, intParam, parseBody, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  productCaracteristicasSchema,
  productDescriptionSchema,
  productCommissionRateSchema,
  productEstadoSchema,
  productStockSchema,
  productTipoSchema,
  productWebsiteUrlSchema,
} from "@/lib/catalog-schema";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import { canManageTeam } from "@/lib/auth/team-roles";
import { validateProjectMember } from "@/server/projects/members";
import { galleryByProducts, primaryImagesByProducts } from "@/server/catalog/images";
import { costSummariesByProducts } from "@/server/catalog/costs";
import { linkedContactsForProperties } from "@/server/offers/service";
import {
  createCatalogProduct,
  listCatalogProducts,
} from "@/server/catalog/service";

export const dynamic = "force-dynamic";

/** GET — listar catálogo de productos */
export const GET = withPermission("catalog:access", async (session, req: Request) => {
  await ensureCatalogFichaSchema();
  const url = new URL(req.url);
  const limit = intParam(url, "limit", { fallback: 100, min: 1, max: 500 });

  const products = await listCatalogProducts(session.organizationId, {
    limit,
    assignedUserId: canManageTeam(session.role) ? undefined : session.userId,
    includeUnassigned: !canManageTeam(session.role),
  });
  // Una sola consulta para toda la lista. Pedir la foto por producto eran 500
  // viajes al servidor en un catálogo grande, por pantalla.
  const images = await primaryImagesByProducts(
    session.organizationId,
    products.map((p) => p.id)
  );
  // Idem con el costo: una consulta para toda la lista, no 500. Si la lectura
  // falla, falla la rejilla entera — «sin receta» (`null`) es un estado real,
  // un error disfrazado de catálogo vacío no.
  const costs = await costSummariesByProducts(
    session.organizationId,
    canManageTeam(session.role) ? products.map((p) => p.id) : []
  );
  const imagesByProduct = await galleryByProducts(
    session.organizationId,
    products.map((p) => p.id)
  );
  const linkedContacts = await linkedContactsForProperties(
    session.organizationId,
    products.filter((product) => product.tipo === "inmueble").map((product) => product.id),
    canManageTeam(session.role) ? undefined : session.userId
  );
  const supplierRows = await getDb().select({ id: schema.supplier.id, name: schema.supplier.name, tradeName: schema.supplier.tradeName })
    .from(schema.supplier).where(scoped(schema.supplier.organizationId, session.organizationId));
  const supplierNames = new Map(supplierRows.map((supplier) => [supplier.id, supplier.tradeName || supplier.name]));

  return Response.json({
  products: products.map((p) => ({
    ...p,
    supplierName: p.supplierId ? supplierNames.get(p.supplierId) ?? null : null,
    commissionAmountCents: Math.round(p.price * (p.commissionRateBps ?? 0) / 10_000),
    commissionRateBps: canManageTeam(session.role) ? p.commissionRateBps : null,
      primaryImage: images[p.id] ?? null,
      images: imagesByProduct[p.id] ?? [],
      costSummary: canManageTeam(session.role) ? costs[p.id] ?? null : null,
      linkedContactId: linkedContacts.get(p.id)?.contactId ?? null,
      linkedContactName: linkedContacts.get(p.id)?.contactName ?? null,
    })),
  });
});

const postSchema = z.object({
  name: z.string().min(1).max(255),
  tipo: productTipoSchema.default("producto"),
  estado: productEstadoSchema.default("disponible"),
  available: z.boolean().optional(),
  description: productDescriptionSchema.nullable().optional(),
  caracteristicas: productCaracteristicasSchema.nullable().optional(),
  shortDescription: z.string().max(500).nullable().optional(),
  websiteUrl: productWebsiteUrlSchema.nullable().optional(),
  stock: productStockSchema.optional(),
  commissionRateBps: productCommissionRateSchema.optional(),
  assignedUserId: z.string().min(1).max(255).nullable().optional(),
  supplierId: z.string().min(1).max(255).nullable().optional(),
  price: z.number().int().min(0),
  currency: z.string().default("MXN"),
});

/** POST — crear producto en catálogo */
export const POST = withPermission("catalog:access", async (session, req: Request) => {
  await ensureCatalogFichaSchema();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;
  if (!canManageTeam(session.role) && body.data.commissionRateBps !== undefined) {
    return apiError(403, "forbidden", "Solo administración puede configurar comisiones.");
  }
  try {
    await validateProjectMember(session.organizationId, body.data.assignedUserId);
  } catch {
    return apiError(422, "invalid_member", "El asesor debe pertenecer a este negocio.");
  }
  if (body.data.supplierId) {
    const [supplier] = await getDb().select({ id: schema.supplier.id }).from(schema.supplier)
      .where(scoped(schema.supplier.organizationId, session.organizationId, eq(schema.supplier.id, body.data.supplierId))).limit(1);
    if (!supplier) return apiError(422, "invalid_supplier", "El proveedor no pertenece a este negocio.");
  }

  const tooLong = textOverLimit([
    { label: "El título", value: body.data.name, max: PDF_TEXT_LIMITS.productName },
    { label: "La descripción corta", value: body.data.shortDescription, max: PDF_TEXT_LIMITS.productShortDescription },
    { label: "La descripción", value: body.data.description, max: PDF_TEXT_LIMITS.productDescription },
  ]);
  if (tooLong) return apiError(422, "text_too_long", tooLong);

  // Misma fuente que el MCP: alta idéntica venga de la UI o de ChatGPT.
  const { id } = await createCatalogProduct({
    organizationId: session.organizationId,
    actorUserId: session.userId,
    // Lo que captura un asesor queda a su nombre: sin eso no podría subirle fotos ni editarlo.
    assignedUserId: canManageTeam(session.role) ? body.data.assignedUserId ?? null : session.userId,
    supplierId: body.data.supplierId ?? null,
    name: body.data.name,
    tipo: body.data.tipo,
    estado: body.data.estado,
    available: canManageTeam(session.role) ? body.data.available : undefined,
    description: body.data.description ?? null,
    caracteristicas: body.data.caracteristicas ?? null,
    shortDescription: body.data.shortDescription ?? null,
    websiteUrl: body.data.websiteUrl ?? null,
    stock: body.data.stock ?? null,
    commissionRateBps: body.data.commissionRateBps,
    price: body.data.price,
    currency: body.data.currency,
  });

  return Response.json({ ok: true, product: { id } }, { status: 201 });
});

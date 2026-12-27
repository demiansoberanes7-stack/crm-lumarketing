import { planRoom } from "@/server/saas/access";
import { publicMessage } from "@/lib/public-error";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { apiError, withPermission } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { canManageTeam } from "@/lib/auth/team-roles";
import { canEditProduct } from "@/server/catalog/service";
import { parseCsv } from "@/lib/csv";
import { safeHttpUrl } from "@/lib/safe-url";

export const dynamic = "force-dynamic";

const importSchema = z.object({
  csv: z.string().min(1, "CSV vacío").max(2_000_000, "Archivo demasiado grande (máx 2 MB)"),
});

type Mapped = {
  name: string;
  priceCents: number;
  shortDescription: string | null;
  websiteUrl: string | null;
  stock: number | null;
  commissionRateBps: number;
};

/** Mapea headers comunes del CSV a campos del inventario. */
function mapRow(row: Record<string, string>): Mapped | null {
  const name = (row["nombre"] || row["name"] || row["producto"] || "").trim();
  const priceRaw = (row["precio_mxn"] || row["precio"] || row["price"] || "").trim();
  if (!name || !priceRaw) return null;

  // "$1,234.50", "1234.50", "1234" → centavos.
  const priceNum = Number(priceRaw.replace(/[^0-9.\-]/g, ""));
  if (!Number.isFinite(priceNum) || priceNum < 0) return null;

  const shortDescription =
    (row["descripcion_corta"] || row["descripcion"] || row["shortdescription"] || "").trim() || null;
  // La URL llega en el CSV que armó otro (el listado de precios de un
  // proveedor). Se valida igual que en `productWebsiteUrlSchema`, que ya usan
  // POST /api/catalog, PATCH /api/catalog/[id] y las acciones MCP: una celda
  // `javascript:…` guardada tal cual se vuelve XSS en la tarjeta del producto.
  // Si no es HTTP(S) se descarta el enlace, no la fila: el producto importa.
  const websiteUrl = safeHttpUrl(
    row["url_sitio"] || row["url"] || row["sitio"] || row["websiteurl"] || ""
  );

  // inventario vacío = sin control (null); número → piezas.
  const stockRaw = (row["inventario"] || row["stock"] || row["piezas"] || "").trim();
  let stock: number | null = null;
  if (stockRaw) {
    const n = Number(stockRaw.replace(/[^0-9\-]/g, ""));
    if (Number.isFinite(n) && n >= 0) stock = Math.floor(n);
  }

  const commissionRaw = (row["comision_porcentaje"] || row["comision"] || row["commission"] || "0").trim();
  const commission = Number(commissionRaw.replace(/[^0-9.\-]/g, ""));
  const commissionRateBps = Number.isFinite(commission) && commission >= 0
    ? Math.min(10_000, Math.round(commission * 100))
    : 0;

  return {
    name: name.slice(0, 255),
    priceCents: Math.round(priceNum * 100),
    shortDescription: shortDescription ? shortDescription.slice(0, 500) : null,
    websiteUrl,
    stock,
    commissionRateBps,
  };
}

export const POST = withPermission("catalog:access", async (session, req: Request) => {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return apiError(422, "invalid_body", "El body debe ser JSON válido");
  }
  const parsed = importSchema.safeParse(raw);
  if (!parsed.success) {
    return apiError(422, "invalid_body", parsed.error.issues[0]?.message ?? "Body inválido");
  }

  const rows = parseCsv(parsed.data.csv);
  if (rows.length === 0) {
    return apiError(422, "empty_csv", "El archivo no tiene filas de datos");
  }
  if (rows.length > 2000) {
    return apiError(422, "too_many_rows", "Máximo 2000 productos por importación");
  }

  const db = getDb();

  // Mapa de productos existentes por nombre (minúsculas) para hacer upsert.
  const existing = await db
    .select({
      id: schema.catalogProduct.id,
      name: schema.catalogProduct.name,
      assignedUserId: schema.catalogProduct.assignedUserId,
      createdBy: schema.catalogProduct.createdBy,
    })
    .from(schema.catalogProduct)
    .where(scoped(schema.catalogProduct.organizationId, session.organizationId));
  const manager = canManageTeam(session.role);
  const editable = existing.filter((p) => canEditProduct(session, p));
  const byName = new Map(editable.map((p) => [p.name.toLowerCase(), p.id]));

  // Un asesor solo importa lo suyo. Si el archivo toca una ficha que no puede
  // editar se rechaza entero, antes de escribir nada: a medias no sabría qué
  // precios cambiaron. Se dan los números de fila, no de quién es la ficha.
  if (!manager) {
    const taken = new Set(existing.map((p) => p.name.toLowerCase()));
    const blocked: number[] = [];
    rows.forEach((row, index) => {
      const key = row ? mapRow(row)?.name.toLowerCase() : undefined;
      if (key && taken.has(key) && !byName.has(key)) blocked.push(index + 2);
    });
    if (blocked.length > 0) {
      const shown = blocked.slice(0, 10).join(", ") + (blocked.length > 10 ? "…" : "");
      return apiError(
        403,
        "forbidden",
        `No se importó nada: el archivo cambia fichas que no están a tu nombre (${blocked.length === 1 ? "fila" : "filas"} ${shown}). Quítalas o pide el cambio a administración.`
      );
    }
  }

  const room = await planRoom(session.organizationId, "propiedades");
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors: { row: number; message: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) {
      skipped++;
      continue;
    }
    const mapped = mapRow(row);
    if (!mapped) {
      skipped++;
      errors.push({ row: i + 2, message: "Falta nombre o precio" });
      continue;
    }

    const key = mapped.name.toLowerCase();
    const existingId = byName.get(key);

    try {
      if (existingId) {
        await db
          .update(schema.catalogProduct)
          .set({
            price: mapped.priceCents,
            shortDescription: mapped.shortDescription,
            websiteUrl: mapped.websiteUrl,
            stock: mapped.stock,
            // La comisión la fija administración, igual que en la ficha.
            ...(manager ? { commissionRateBps: mapped.commissionRateBps } : {}),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.catalogProduct.id, existingId),
              scoped(schema.catalogProduct.organizationId, session.organizationId)
            )
          );
        updated++;
      } else {
        if (created >= room.left) {
          skipped++;
          errors.push({ row: i + 2, message: room.message });
          continue;
        }
        const id = newId("catalogProduct");
        await db.insert(schema.catalogProduct).values({
          id,
          organizationId: session.organizationId,
          name: mapped.name,
          shortDescription: mapped.shortDescription,
          websiteUrl: mapped.websiteUrl,
          stock: mapped.stock,
          ...(manager
            ? { commissionRateBps: mapped.commissionRateBps }
            : { assignedUserId: session.userId }),
          createdBy: session.userId,
          price: mapped.priceCents,
          currency: "MXN",
        });
        byName.set(key, id);
        created++;
      }
    } catch (err) {
      skipped++;
      errors.push({ row: i + 2, message: publicMessage(err, "Error al guardar") });
    }
  }

  return Response.json({ created, updated, skipped, errors: errors.slice(0, 50) });
});

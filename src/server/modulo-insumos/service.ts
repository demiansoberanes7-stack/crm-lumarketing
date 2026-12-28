import { createHash, randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  moduloInsumosInstructive,
  moduloInsumosInstructionVersion,
  moduloInsumosMaterial,
  moduloInsumosMovement,
  moduloInsumosProduction,
  type ModuloInsumosLine,
} from "@/lib/modulo-insumos/schema";
import { proyectarInsumos, type LineaProyeccionInsumo, type ProyeccionInsumos } from "@/lib/modulo-insumos/calculo";

const id = (kind: string) => `${kind}_${randomUUID().replaceAll("-", "")}`;
export const newMaterialId = () => id("moi");
const amount = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export type ModuloInsumoDto = {
  id: string;
  name: string;
  unit: string;
  unitPriceCents: number | null;
  minimumQuantity: number | null;
  currentQuantity: number | null;
  active: boolean;
  updatedAt: string;
};

export type ModuloInstructiveDto = {
  id: string;
  productId: string | null;
  productName: string | null;
  name: string;
  active: boolean;
  versionId: string;
  version: number;
  instructionsText: string;
  lines: ModuloInsumosLine[];
  sourceRecipeHash: string | null;
  sourceChanged: boolean;
  updatedAt: string;
};

export type ModuloProductOption = { id: string; name: string; recipeLines: number };
export type ModuloInstructiveLineDraft = {
  id?: string;
  materialId: string;
  quantity: number | null;
  wastePercent: number | null;
};

export class ModuloInsumosError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

async function upsertMaterialFromRecipe(
  tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],
  organizationId: string,
  line: { name: string; unit: string; unitPriceCents: number }
): Promise<string> {
  const rows = await tx.execute(sql`
    INSERT INTO modulo_insumos_material
      (id, organization_id, name, unit, unit_price_cents, active, created_at, updated_at)
    VALUES (${id("moi")}, ${organizationId}, ${line.name.trim()}, ${line.unit.trim()}, ${line.unitPriceCents}, true, now(), now())
    ON CONFLICT (organization_id, name, unit) DO UPDATE
      SET unit_price_cents = COALESCE(modulo_insumos_material.unit_price_cents, EXCLUDED.unit_price_cents),
          updated_at = now()
    RETURNING id
  `);
  const row = rows[0] as { id: string } | undefined;
  if (!row) throw new ModuloInsumosError("material_save_failed", "No se pudo vincular el insumo.");
  return row.id;
}

async function getModuleMaterials(organizationId: string, includeInactive = false): Promise<ModuloInsumoDto[]> {
  const db = getDb();
  const rows = await db.execute(sql`
    SELECT m.id, m.name, m.unit, m.unit_price_cents AS "unitPriceCents",
           m.minimum_quantity AS "minimumQuantity", m.active,
            m.inventory_initialized_at AS "inventoryInitializedAt", m.updated_at AS "updatedAt",
            CASE WHEN m.inventory_initialized_at IS NULL THEN NULL
             ELSE COALESCE(SUM(mv.quantity_delta), 0)::numeric(14,4)::text END AS "currentQuantity"
    FROM modulo_insumos_material m
    LEFT JOIN modulo_insumos_movement mv
      ON mv.material_id = m.id AND mv.organization_id = m.organization_id
    WHERE m.organization_id = ${organizationId}
      ${includeInactive ? sql`` : sql`AND m.active = true`}
    GROUP BY m.id
    ORDER BY lower(m.name), lower(m.unit)
  `);
  return rows.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id),
      name: String(r.name),
      unit: String(r.unit),
      unitPriceCents: r.unitPriceCents === null ? null : Number(r.unitPriceCents),
      minimumQuantity: amount(r.minimumQuantity as string | number | null),
      currentQuantity: r.currentQuantity === null ? null : amount(r.currentQuantity as string | number),
      active: Boolean(r.active),
      updatedAt: r.updatedAt instanceof Date
        ? r.updatedAt.toISOString()
        : String(r.updatedAt ?? new Date().toISOString()),
    };
  });
}

export async function listModuloInsumos(organizationId: string, query = "") {
  const materials = await getModuleMaterials(organizationId);
  const normalizedQuery = query.trim().toLocaleLowerCase("es-MX");
  return materials.filter((material) => !normalizedQuery
    || material.name.toLocaleLowerCase("es-MX").includes(normalizedQuery));
}

export async function listModuloMaterialsForEditor(organizationId: string) {
  return getModuleMaterials(organizationId);
}

export async function createModuloInsumo(input: {
  organizationId: string;
  name: string;
  unit: string;
  unitPriceCents: number | null;
  minimumQuantity: number | null;
  openingQuantity: number | null;
  userId: string;
}): Promise<ModuloInsumoDto> {
  const db = getDb();
  const materialId = id("moi");
  await db.transaction(async (tx) => {
    await tx.insert(moduloInsumosMaterial).values({
      id: materialId,
      organizationId: input.organizationId,
      name: input.name.trim(),
      unit: input.unit.trim(),
      unitPriceCents: input.unitPriceCents,
      minimumQuantity: input.minimumQuantity === null ? null : String(input.minimumQuantity),
      active: true,
      inventoryInitializedAt: input.openingQuantity === null ? null : new Date(),
    });
    if (input.openingQuantity !== null) {
      await tx.insert(moduloInsumosMovement).values({
        id: id("moim"), organizationId: input.organizationId, materialId,
        kind: "opening", quantityDelta: String(input.openingQuantity),
        note: "Existencia inicial capturada en Insumos", createdBy: input.userId,
      });
    }
  });
  const created = await getModuleMaterials(input.organizationId, true);
  const result = created.find((material) => material.id === materialId);
  if (!result) throw new ModuloInsumosError("material_not_found", "No se pudo leer el insumo creado.");
  return result;
}

export async function updateModuloInsumo(input: {
  organizationId: string;
  materialId: string;
  name?: string;
  unitPriceCents?: number | null;
  minimumQuantity?: number | null;
  targetQuantity?: number;
  active?: boolean;
  userId: string;
}): Promise<ModuloInsumoDto> {
  const db = getDb();
  await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`
      SELECT id, name, unit, unit_price_cents AS "unitPriceCents", minimum_quantity AS "minimumQuantity",
             active, inventory_initialized_at AS "inventoryInitializedAt"
      FROM modulo_insumos_material
      WHERE organization_id = ${input.organizationId} AND id = ${input.materialId}
      FOR UPDATE
    `);
    const material = rows[0] as Record<string, unknown> | undefined;
    if (!material) throw new ModuloInsumosError("material_not_found", "Insumo no encontrado.");

    const patchName = input.name?.trim();
    const patchUnitPrice = input.unitPriceCents;
    const patchMinimum = input.minimumQuantity;
    const patchActive = input.active;
    await tx.update(moduloInsumosMaterial)
      .set({
        ...(patchName ? { name: patchName } : {}),
        ...(patchUnitPrice !== undefined ? { unitPriceCents: patchUnitPrice } : {}),
        ...(patchMinimum !== undefined ? { minimumQuantity: patchMinimum === null ? null : String(patchMinimum) } : {}),
        ...(patchActive !== undefined ? { active: patchActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(moduloInsumosMaterial.organizationId, input.organizationId), eq(moduloInsumosMaterial.id, input.materialId)));

    if (input.targetQuantity !== undefined) {
      const currentRows = await tx.execute(sql`
        SELECT COALESCE(SUM(quantity_delta), 0)::numeric(14,4)::text AS quantity
        FROM modulo_insumos_movement
        WHERE organization_id = ${input.organizationId} AND material_id = ${input.materialId}
      `);
      const current = amount((currentRows[0] as { quantity: string } | undefined)?.quantity) ?? 0;
      const initialized = material.inventoryInitializedAt !== null;
      const delta = input.targetQuantity - current;
      if (!initialized || Math.abs(delta) >= 0.00005) {
        await tx.insert(moduloInsumosMovement).values({
          id: id("moim"), organizationId: input.organizationId, materialId: input.materialId,
          kind: initialized ? "adjustment" : "opening", quantityDelta: String(initialized ? delta : input.targetQuantity),
          note: initialized ? "Ajuste de existencia desde Insumos" : "Existencia inicial capturada en Insumos",
          createdBy: input.userId,
        });
      }
      await tx.update(moduloInsumosMaterial)
        .set({ inventoryInitializedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(moduloInsumosMaterial.organizationId, input.organizationId), eq(moduloInsumosMaterial.id, input.materialId)));
    }
  });
  const materials = await getModuleMaterials(input.organizationId, true);
  const updated = materials.find((material) => material.id === input.materialId);
  if (!updated) throw new ModuloInsumosError("material_not_found", "Insumo no encontrado.");
  return updated;
}

export async function deleteModuloInsumo(
  organizationId: string,
  materialId: string
): Promise<{ deleted: boolean; archived: boolean }> {
  return getDb().transaction(async (tx) => {
    const rows = await tx.select({ id: moduloInsumosMaterial.id }).from(moduloInsumosMaterial)
      .where(and(eq(moduloInsumosMaterial.organizationId, organizationId), eq(moduloInsumosMaterial.id, materialId)))
      .limit(1)
      .for("update");
    if (!rows[0]) throw new ModuloInsumosError("material_not_found", "Insumo no encontrado.");
    const movements = await tx.execute(sql`
      SELECT count(*)::int AS count FROM modulo_insumos_movement
      WHERE organization_id = ${organizationId} AND material_id = ${materialId}
    `);
    const count = Number((movements[0] as { count: number } | undefined)?.count ?? 0);
    if (count > 0) {
      await tx.update(moduloInsumosMaterial)
        .set({ active: false, updatedAt: new Date() })
        .where(and(eq(moduloInsumosMaterial.organizationId, organizationId), eq(moduloInsumosMaterial.id, materialId)));
      return { deleted: false, archived: true };
    }
    await tx.delete(moduloInsumosMaterial)
      .where(and(eq(moduloInsumosMaterial.organizationId, organizationId), eq(moduloInsumosMaterial.id, materialId)));
    return { deleted: true, archived: false };
  });
}

async function currentRecipe(organizationId: string, productId: string) {
  const db = getDb();
  const products = await db.execute(sql`
    SELECT id, name, updated_at AS "updatedAt"
    FROM catalog_product WHERE organization_id = ${organizationId} AND id = ${productId} AND tipo = 'producto'
    LIMIT 1
  `);
  const product = products[0] as { id: string; name: string; updatedAt: Date | string } | undefined;
  if (!product) throw new ModuloInsumosError("product_not_found", "Producto no encontrado en el catálogo.");
  const rows = await db.execute(sql`
    SELECT id, name, quantity::text AS quantity, unit, unit_price_cents AS "unitPriceCents", position, updated_at AS "updatedAt"
    FROM product_cost_line
    WHERE organization_id = ${organizationId} AND product_id = ${productId}
    ORDER BY position, created_at
  `);
  const recipe = rows as unknown as Array<{ id: string; name: string; quantity: string; unit: string; unitPriceCents: number; position: number; updatedAt: Date | string }>;
  const canonicalRecipe = recipe.map((line) => ({
    name: line.name.trim(), quantity: String(line.quantity), unit: line.unit.trim(),
    unitPriceCents: Number(line.unitPriceCents), position: Number(line.position),
  }));
  const sourceHash = createHash("sha256").update(JSON.stringify(canonicalRecipe)).digest("hex");
  const updatedAt = recipe.reduce<Date | null>((max, line) => {
    const current = line.updatedAt instanceof Date ? line.updatedAt : new Date(line.updatedAt);
    return !max || current > max ? current : max;
  }, null);
  return { product, recipe, sourceHash, updatedAt };
}

async function currentRecipeHashes(
  organizationId: string,
  productIds: string[]
): Promise<Map<string, string>> {
  if (productIds.length === 0) return new Map();
  const rows = await getDb().execute(sql`
    SELECT p.id AS "productId", c.id AS "lineId", c.name,
      c.quantity::text AS quantity, c.unit,
      c.unit_price_cents AS "unitPriceCents", c.position
    FROM catalog_product p
    LEFT JOIN product_cost_line c
      ON c.organization_id = p.organization_id AND c.product_id = p.id
    WHERE p.organization_id = ${organizationId}
      AND p.tipo = 'producto'
      AND p.id IN (${sql.join(productIds.map((productId) => sql`${productId}`), sql`, `)})
    ORDER BY p.id, c.position, c.created_at
  `);
  type RecipeRow = {
    productId: string;
    lineId: string | null;
    name: string | null;
    quantity: string | null;
    unit: string | null;
    unitPriceCents: number | null;
    position: number | null;
  };
  const recipes = new Map<string, Array<{
    name: string;
    quantity: string;
    unit: string;
    unitPriceCents: number;
    position: number;
  }>>();
  for (const row of rows as unknown as RecipeRow[]) {
    const recipe = recipes.get(row.productId) ?? [];
    if (row.lineId !== null) {
      recipe.push({
        name: String(row.name ?? "").trim(),
        quantity: String(row.quantity ?? "0"),
        unit: String(row.unit ?? "").trim(),
        unitPriceCents: Number(row.unitPriceCents ?? 0),
        position: Number(row.position ?? 0),
      });
    }
    recipes.set(row.productId, recipe);
  }
  return new Map([...recipes].map(([productId, recipe]) => [
    productId,
    createHash("sha256").update(JSON.stringify(recipe)).digest("hex"),
  ]));
}

export async function availableModuloProducts(organizationId: string): Promise<ModuloProductOption[]> {
  const rows = await getDb().execute(sql`
    SELECT p.id, p.name, count(c.id)::int AS "recipeLines"
    FROM catalog_product p
    LEFT JOIN product_cost_line c ON c.product_id = p.id AND c.organization_id = p.organization_id
    WHERE p.organization_id = ${organizationId} AND p.tipo = 'producto'
    GROUP BY p.id
    ORDER BY lower(p.name)
  `);
  return (rows as unknown as Array<{ id: string; name: string; recipeLines: number }>).map((row) => ({
    id: row.id, name: row.name, recipeLines: Number(row.recipeLines),
  }));
}

export async function listModuloInstructives(organizationId: string): Promise<ModuloInstructiveDto[]> {
  const rows = await getDb().execute(sql`
    SELECT i.id, i.product_id AS "productId", p.name AS "productName", i.name, i.active, i.updated_at AS "updatedAt",
      v.id AS "versionId", v.version, v.instructions_text AS "instructionsText", v.lines,
      v.source_recipe_hash AS "sourceRecipeHash"
    FROM modulo_insumos_instructive i
    LEFT JOIN catalog_product p ON p.id = i.product_id AND p.organization_id = i.organization_id
    LEFT JOIN LATERAL (
      SELECT id, version, instructions_text, lines, source_recipe_hash
      FROM modulo_insumos_instruction_version v0
      WHERE v0.organization_id = i.organization_id AND v0.instruction_id = i.id
      ORDER BY version DESC LIMIT 1
    ) v ON true
    WHERE i.organization_id = ${organizationId} AND i.deleted_at IS NULL
    ORDER BY i.active DESC, lower(i.name)
  `);
  const instructions = rows as Array<Record<string, unknown>>;
  const sourceProductIds = [...new Set(instructions
    .filter((row) => row.productId && row.sourceRecipeHash)
    .map((row) => String(row.productId)))];
  const sourceHashes = await currentRecipeHashes(organizationId, sourceProductIds);
  return instructions.map((row) => {
    const currentHash = row.productId ? sourceHashes.get(String(row.productId)) : undefined;
    const sourceChanged = Boolean(currentHash && currentHash !== row.sourceRecipeHash);
    return {
      id: String(row.id),
      productId: row.productId === null ? null : String(row.productId),
      productName: row.productName === null ? null : String(row.productName),
      name: String(row.name),
      active: Boolean(row.active),
      versionId: String(row.versionId ?? ""),
      version: Number(row.version ?? 0),
      instructionsText: String(row.instructionsText ?? ""),
      lines: Array.isArray(row.lines) ? row.lines as ModuloInsumosLine[] : [],
      sourceRecipeHash: row.sourceRecipeHash === null ? null : String(row.sourceRecipeHash),
      sourceChanged,
      updatedAt: row.updatedAt instanceof Date
        ? row.updatedAt.toISOString()
        : String(row.updatedAt ?? new Date().toISOString()),
    };
  });
}

async function insertInitialInstruction(input: {
  tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
  organizationId: string;
  productId: string;
  name: string;
  text?: string;
  sourceHash: string | null;
  sourceUpdatedAt: Date | null;
  lines: ModuloInsumosLine[];
}): Promise<string> {
  const instructionId = id("moi");
  const versionId = id("moiv");
  await input.tx.insert(moduloInsumosInstructive).values({
    id: instructionId, organizationId: input.organizationId, productId: input.productId,
    name: input.name, active: true,
  });
  await input.tx.insert(moduloInsumosInstructionVersion).values({
    id: versionId, organizationId: input.organizationId, instructionId,
    version: 1, instructionsText: input.text ?? "", lines: input.lines,
    sourceRecipeHash: input.sourceHash,
    sourceRecipeUpdatedAt: input.sourceUpdatedAt,
  });
  return instructionId;
}

export async function importModuloInstruction(organizationId: string, productId: string): Promise<ModuloInstructiveDto> {
  const source = await currentRecipe(organizationId, productId);
  const existing = await getDb().select({ id: moduloInsumosInstructive.id })
    .from(moduloInsumosInstructive)
    .where(and(eq(moduloInsumosInstructive.organizationId, organizationId), eq(moduloInsumosInstructive.productId, productId), eq(moduloInsumosInstructive.active, true)))
    .limit(1);
  if (existing[0]) throw new ModuloInsumosError("instruction_exists", "Ya existe un instructivo activo para este producto. Puedes duplicarlo o crear una nueva versión.");

  const createdId = await getDb().transaction(async (tx) => {
    const lines: ModuloInsumosLine[] = [];
    for (const row of source.recipe) {
      const materialId = await upsertMaterialFromRecipe(tx, organizationId, {
        name: row.name, unit: row.unit, unitPriceCents: Number(row.unitPriceCents),
      });
      lines.push({
        id: id("moil"), materialId, sourceCostLineId: row.id, name: row.name,
        quantity: String(row.quantity), unit: row.unit, unitPriceCents: Number(row.unitPriceCents),
        wastePercent: null,
      });
    }
    return insertInitialInstruction({
      tx, organizationId, productId, name: source.product.name,
      sourceHash: source.sourceHash, sourceUpdatedAt: source.updatedAt, lines,
    });
  });
  const result = (await listModuloInstructives(organizationId)).find((instruction) => instruction.id === createdId);
  if (!result) throw new ModuloInsumosError("instruction_not_found", "No se pudo leer el instructivo creado.");
  return result;
}

export async function duplicateModuloInstruction(organizationId: string, instructionId: string): Promise<ModuloInstructiveDto> {
  const originals = await getDb().select({
    id: moduloInsumosInstructive.id, productId: moduloInsumosInstructive.productId,
    name: moduloInsumosInstructive.name,
  }).from(moduloInsumosInstructive)
    .where(and(eq(moduloInsumosInstructive.organizationId, organizationId), eq(moduloInsumosInstructive.id, instructionId), isNull(moduloInsumosInstructive.deletedAt)))
    .limit(1);
  const original = originals[0];
  if (!original) throw new ModuloInsumosError("instruction_not_found", "Instructivo no encontrado.");
  const latest = await getDb().select({
    instructionsText: moduloInsumosInstructionVersion.instructionsText,
    lines: moduloInsumosInstructionVersion.lines,
    sourceRecipeHash: moduloInsumosInstructionVersion.sourceRecipeHash,
    sourceRecipeUpdatedAt: moduloInsumosInstructionVersion.sourceRecipeUpdatedAt,
  }).from(moduloInsumosInstructionVersion)
    .where(and(eq(moduloInsumosInstructionVersion.organizationId, organizationId), eq(moduloInsumosInstructionVersion.instructionId, instructionId)))
    .orderBy(sql`${moduloInsumosInstructionVersion.version} DESC`)
    .limit(1);
  const version = latest[0];
  if (!version) throw new ModuloInsumosError("instruction_version_not_found", "El instructivo no tiene una versión para duplicar.");
  const createdId = await getDb().transaction((tx) => insertInitialInstruction({
    tx, organizationId, productId: original.productId ?? "", name: `${original.name} (copia)`,
    text: version.instructionsText, sourceHash: version.sourceRecipeHash,
    sourceUpdatedAt: version.sourceRecipeUpdatedAt, lines: version.lines as ModuloInsumosLine[],
  }));
  const result = (await listModuloInstructives(organizationId)).find((instruction) => instruction.id === createdId);
  if (!result) throw new ModuloInsumosError("instruction_not_found", "No se pudo leer el instructivo duplicado.");
  return result;
}

export async function updateModuloInstruction(input: {
  organizationId: string;
  instructionId: string;
  expectedVersion: number;
  name: string;
  instructionsText: string;
  lines: ModuloInstructiveLineDraft[];
  userId: string;
}): Promise<ModuloInstructiveDto> {
  const versionId = id("moiv");
  await getDb().transaction(async (tx) => {
    const current = await tx.execute(sql`
      SELECT i.id, COALESCE(v.version, 0)::int AS version
      FROM modulo_insumos_instructive i
      LEFT JOIN LATERAL (
        SELECT version FROM modulo_insumos_instruction_version v0
        WHERE v0.organization_id=i.organization_id AND v0.instruction_id=i.id
        ORDER BY version DESC LIMIT 1
      ) v ON true
      WHERE i.organization_id=${input.organizationId} AND i.id=${input.instructionId}
      FOR UPDATE OF i
    `);
    const row = current[0] as { id: string; version: number } | undefined;
    if (!row) throw new ModuloInsumosError("instruction_not_found", "Instructivo no encontrado.");
    if (Number(row.version) !== input.expectedVersion) throw new ModuloInsumosError("version_conflict", "El instructivo cambió en otra sesión. Recarga antes de guardar.");
    const latest = await tx.select({
      sourceRecipeHash: moduloInsumosInstructionVersion.sourceRecipeHash,
      sourceRecipeUpdatedAt: moduloInsumosInstructionVersion.sourceRecipeUpdatedAt,
      lines: moduloInsumosInstructionVersion.lines,
    }).from(moduloInsumosInstructionVersion)
      .where(and(eq(moduloInsumosInstructionVersion.organizationId, input.organizationId), eq(moduloInsumosInstructionVersion.instructionId, input.instructionId)))
      .orderBy(sql`${moduloInsumosInstructionVersion.version} DESC`).limit(1);
    const oldLines = new Map(((latest[0]?.lines ?? []) as ModuloInsumosLine[]).map((line) => [line.id, line]));
    const snapshotLines: ModuloInsumosLine[] = [];
    for (const draft of input.lines) {
      const old = draft.id ? oldLines.get(draft.id) : undefined;
      if (old && old.materialId === draft.materialId) {
        snapshotLines.push({ ...old, quantity: draft.quantity === null ? null : String(draft.quantity), wastePercent: draft.wastePercent === null ? null : String(draft.wastePercent) });
        continue;
      }
      const material = await tx.select({
        id: moduloInsumosMaterial.id,
        name: moduloInsumosMaterial.name,
        unit: moduloInsumosMaterial.unit,
        unitPriceCents: moduloInsumosMaterial.unitPriceCents,
      }).from(moduloInsumosMaterial)
        .where(and(eq(moduloInsumosMaterial.organizationId, input.organizationId), eq(moduloInsumosMaterial.id, draft.materialId)))
        .limit(1);
      const selected = material[0];
      if (!selected) throw new ModuloInsumosError("material_not_found", "Selecciona un insumo válido para cada línea.");
      snapshotLines.push({
        id: id("moil"), materialId: selected.id, sourceCostLineId: null,
        name: selected.name, quantity: draft.quantity === null ? null : String(draft.quantity),
        unit: selected.unit, unitPriceCents: selected.unitPriceCents,
        wastePercent: draft.wastePercent === null ? null : String(draft.wastePercent),
      });
    }
    await tx.update(moduloInsumosInstructive)
      .set({ name: input.name.trim(), updatedAt: new Date() })
      .where(and(eq(moduloInsumosInstructive.organizationId, input.organizationId), eq(moduloInsumosInstructive.id, input.instructionId)));
    await tx.insert(moduloInsumosInstructionVersion).values({
      id: versionId, organizationId: input.organizationId, instructionId: input.instructionId,
      version: Number(row.version) + 1, instructionsText: input.instructionsText,
      lines: snapshotLines, sourceRecipeHash: latest[0]?.sourceRecipeHash ?? null,
      sourceRecipeUpdatedAt: latest[0]?.sourceRecipeUpdatedAt ?? null, createdBy: input.userId,
    });
  });
  const result = (await listModuloInstructives(input.organizationId)).find((instruction) => instruction.id === input.instructionId);
  if (!result) throw new ModuloInsumosError("instruction_not_found", "No se pudo leer el instructivo guardado.");
  return result;
}

export async function setModuloInstructionActive(organizationId: string, instructionId: string, active: boolean): Promise<void> {
  const rows = await getDb().update(moduloInsumosInstructive)
    .set({ active, updatedAt: new Date() })
    .where(and(eq(moduloInsumosInstructive.organizationId, organizationId), eq(moduloInsumosInstructive.id, instructionId), isNull(moduloInsumosInstructive.deletedAt)))
    .returning({ id: moduloInsumosInstructive.id });
  if (!rows[0]) throw new ModuloInsumosError("instruction_not_found", "Instructivo no encontrado.");
}

/** Borra el instructivo con sus versiones. Si ya se elaboró con él, solo sale de la lista: las elaboraciones y las existencias no cambian. */
export async function deleteModuloInstruction(organizationId: string, instructionId: string): Promise<{ historyKept: boolean }> {
  const mine = and(eq(moduloInsumosInstructive.organizationId, organizationId), eq(moduloInsumosInstructive.id, instructionId), isNull(moduloInsumosInstructive.deletedAt));
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select({ id: moduloInsumosInstructive.id }).from(moduloInsumosInstructive).where(mine).limit(1).for("update");
    if (!row) throw new ModuloInsumosError("instruction_not_found", "Instructivo no encontrado.");
    const [used] = await tx.select({ id: moduloInsumosProduction.id }).from(moduloInsumosProduction)
      .where(and(eq(moduloInsumosProduction.organizationId, organizationId), eq(moduloInsumosProduction.instructionId, instructionId))).limit(1);
    if (used) await tx.update(moduloInsumosInstructive).set({ active: false, deletedAt: new Date(), updatedAt: new Date() }).where(mine);
    else await tx.delete(moduloInsumosInstructive).where(mine);
    return { historyKept: Boolean(used) };
  });
}

async function projectionLines(organizationId: string, instructionId: string) {
  const instructions = await getDb().select({
    id: moduloInsumosInstructive.id,
    productId: moduloInsumosInstructive.productId,
    active: moduloInsumosInstructive.active,
  }).from(moduloInsumosInstructive)
    .where(and(eq(moduloInsumosInstructive.organizationId, organizationId), eq(moduloInsumosInstructive.id, instructionId)))
    .limit(1);
  const instruction = instructions[0];
  if (!instruction) throw new ModuloInsumosError("instruction_not_found", "Instructivo no encontrado.");
  const versions = await getDb().select({
    id: moduloInsumosInstructionVersion.id,
    version: moduloInsumosInstructionVersion.version,
    lines: moduloInsumosInstructionVersion.lines,
  }).from(moduloInsumosInstructionVersion)
    .where(and(eq(moduloInsumosInstructionVersion.organizationId, organizationId), eq(moduloInsumosInstructionVersion.instructionId, instructionId)))
    .orderBy(sql`${moduloInsumosInstructionVersion.version} DESC`).limit(1);
  if (!versions[0]) throw new ModuloInsumosError("instruction_version_not_found", "El instructivo no tiene una versión.");
  const lines = versions[0].lines as ModuloInsumosLine[];
  const materialIds = [...new Set(lines.map((line) => line.materialId).filter((value): value is string => Boolean(value)))];
  const materialState = new Map<string, { quantity: number | null; minimum: number | null }>();
  for (const materialId of materialIds) {
    const rows = await getDb().execute(sql`
      SELECT m.minimum_quantity AS minimum, m.inventory_initialized_at AS initialized_at,
        (SELECT COALESCE(SUM(mv.quantity_delta), 0)::numeric(14,4)::text
         FROM modulo_insumos_movement mv
         WHERE mv.organization_id=m.organization_id AND mv.material_id=m.id) AS quantity
      FROM modulo_insumos_material m
      WHERE m.organization_id=${organizationId} AND m.id=${materialId} AND m.active=true
      LIMIT 1
    `);
    const row = rows[0] as { minimum: string | null; initialized_at: Date | null; quantity: string } | undefined;
    materialState.set(materialId, row ? {
      quantity: row.initialized_at ? amount(row.quantity) : null,
      minimum: amount(row.minimum),
    } : { quantity: null, minimum: null });
  }
  const mapped: LineaProyeccionInsumo[] = lines.map((line) => {
    const state = line.materialId ? materialState.get(line.materialId) : undefined;
    return {
      id: line.id,
      materialId: line.materialId,
      nombre: line.name,
      unidad: line.unit,
      cantidadPorPieza: amount(line.quantity),
      precioUnidadCentavos: line.unitPriceCents === null ? null : Number(line.unitPriceCents),
      mermaPorcentaje: amount(line.wastePercent),
      existenciaAntes: state?.quantity ?? null,
      existenciaMinima: state?.minimum ?? null,
    };
  });
  return { instruction, version: versions[0], lines, mapped };
}

export async function projectModuloInstructive(organizationId: string, instructionId: string, pieces: number | null): Promise<ProyeccionInsumos> {
  const loaded = await projectionLines(organizationId, instructionId);
  return proyectarInsumos(loaded.mapped, pieces);
}

export async function registerModuloProduction(input: {
  organizationId: string;
  instructionId: string;
  pieces: number;
  idempotencyKey: string;
  userId: string;
}): Promise<{ duplicate: boolean; productionId: string; projection: ProyeccionInsumos }> {
  if (!Number.isInteger(input.pieces) || input.pieces < 0) throw new ModuloInsumosError("invalid_pieces", "Las piezas deben ser un entero igual o mayor que cero.");
  const db = getDb();
  const existing = await db.select({ id: moduloInsumosProduction.id }).from(moduloInsumosProduction)
    .where(and(eq(moduloInsumosProduction.organizationId, input.organizationId), eq(moduloInsumosProduction.idempotencyKey, input.idempotencyKey)))
    .limit(1);
  if (existing[0]) {
    return { duplicate: true, productionId: existing[0].id, projection: await projectModuloInstructive(input.organizationId, input.instructionId, input.pieces) };
  }

  const loaded = await projectionLines(input.organizationId, input.instructionId);
  if (!loaded.instruction.active) throw new ModuloInsumosError("instruction_inactive", "Este instructivo está desactivado.");
  const projection = proyectarInsumos(loaded.mapped, input.pieces);
  if (loaded.lines.length === 0) throw new ModuloInsumosError("instruction_empty", "El instructivo no tiene insumos.");
  if (projection.incompletos.length) throw new ModuloInsumosError("instruction_incomplete", `Completa q, precio y merma: ${projection.incompletos.join(", ")}.`);
  const unknownStock = projection.lineas.filter((line) => line.existenciaAntes === null);
  if (unknownStock.length) throw new ModuloInsumosError("stock_unknown", `Captura existencia inicial: ${unknownStock.map((line) => line.nombre).join(", ")}.`);
  const insufficient = projection.lineas.filter((line) => line.estado === "insuficiente");
  if (insufficient.length) throw new ModuloInsumosError("stock_insufficient", `Inventario insuficiente: ${insufficient.map((line) => line.nombre).join(", ")}.`);

  const productionId = id("moip");
  const outcome = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${input.organizationId}:modulo_insumos:${input.idempotencyKey}`}))`);
    const replay = await tx.select({ id: moduloInsumosProduction.id }).from(moduloInsumosProduction)
      .where(and(eq(moduloInsumosProduction.organizationId, input.organizationId), eq(moduloInsumosProduction.idempotencyKey, input.idempotencyKey)))
      .limit(1);
    if (replay[0]) return { duplicate: true as const, productionId: replay[0].id };

    const lockedInstruction = await tx.execute(sql`
      SELECT active FROM modulo_insumos_instructive
      WHERE organization_id=${input.organizationId} AND id=${input.instructionId}
      FOR UPDATE
    `);
    if (!lockedInstruction[0]) throw new ModuloInsumosError("instruction_not_found", "Instructivo no encontrado.");
    if (!(lockedInstruction[0] as { active: boolean }).active) throw new ModuloInsumosError("instruction_inactive", "Este instructivo está desactivado.");

    const materialIds = [...new Set(loaded.lines.map((line) => line.materialId).filter((value): value is string => Boolean(value)))].sort();
    for (const materialId of materialIds) {
      const locked = await tx.execute(sql`
        SELECT id FROM modulo_insumos_material
        WHERE organization_id=${input.organizationId} AND id=${materialId} AND active=true
        FOR UPDATE
      `);
      if (!locked[0]) throw new ModuloInsumosError("material_unavailable", "Un insumo del instructivo ya no está activo.");
    }
    const refreshed = await projectionLines(input.organizationId, input.instructionId);
    const currentProjection = proyectarInsumos(refreshed.mapped, input.pieces);
    if (currentProjection.incompletos.length || currentProjection.lineas.some((line) => line.existenciaAntes === null)) {
      throw new ModuloInsumosError("production_incomplete", "El instructivo o las existencias cambiaron. Actualiza la proyección y vuelve a confirmar.");
    }
    if (currentProjection.lineas.some((line) => line.estado === "insuficiente")) {
      throw new ModuloInsumosError("stock_insufficient", "El inventario cambió y ya no alcanza para esta elaboración.");
    }
    await tx.insert(moduloInsumosProduction).values({
      id: productionId, organizationId: input.organizationId,
      instructionId: input.instructionId, instructionVersionId: String(refreshed.version.id),
      productId: refreshed.instruction.productId,
      pieces: input.pieces,
      costCents: currentProjection.costoElaboracionCentavos ?? 0,
      wasteCostCents: currentProjection.costoMermaCentavos ?? 0,
      idempotencyKey: input.idempotencyKey, createdBy: input.userId,
    });

    const consumptionByMaterial = new Map<string, number>();
    for (const line of currentProjection.lineas) {
      if (!line.materialId || line.usadoConMerma === null) continue;
      consumptionByMaterial.set(line.materialId, (consumptionByMaterial.get(line.materialId) ?? 0) + line.usadoConMerma);
    }
    for (const [materialId, consumption] of consumptionByMaterial) {
      await tx.insert(moduloInsumosMovement).values({
        id: id("moim"), organizationId: input.organizationId, materialId,
        productionId, kind: "production", quantityDelta: String(-consumption),
        note: `Elaboración de ${input.pieces} piezas`, createdBy: input.userId,
      });
    }
    return { duplicate: false as const, productionId, projection: currentProjection };
  });
  if (outcome.duplicate) {
    return {
      duplicate: true,
      productionId: outcome.productionId,
      projection: await projectModuloInstructive(input.organizationId, input.instructionId, input.pieces),
    };
  }
  return outcome;
}

export type ModuloProductionDto = {
  id: string;
  instructionId: string;
  instructionName: string;
  productId: string | null;
  productName: string;
  pieces: number;
  costCents: number;
  wasteCostCents: number;
  createdAt: string;
  archivedAt: string | null;
};

export async function listModuloProductions(input: {
  organizationId: string;
  from?: Date;
  to?: Date;
  productId?: string;
  includeArchived?: boolean;
  offset?: number;
  limit?: number;
}): Promise<{ elaboraciones: ModuloProductionDto[]; hasMore: boolean }> {
  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const limit = Math.min(200, Math.max(1, Math.floor(input.limit ?? 50)));
  const rows = await getDb().execute(sql`
    SELECT p.id, p.instruction_id AS "instructionId", i.name AS "instructionName",
      p.product_id AS "productId", COALESCE(cp.name, i.name) AS "productName",
      p.pieces, p.cost_cents AS "costCents", p.waste_cost_cents AS "wasteCostCents",
      p.created_at AS "createdAt", p.archived_at AS "archivedAt"
    FROM modulo_insumos_production p
    JOIN modulo_insumos_instructive i
      ON i.id = p.instruction_id AND i.organization_id = p.organization_id
    LEFT JOIN catalog_product cp
      ON cp.id = p.product_id AND cp.organization_id = p.organization_id
    WHERE p.organization_id = ${input.organizationId}
      ${input.from ? sql`AND p.created_at >= ${input.from.toISOString()}::timestamp` : sql``}
      ${input.to ? sql`AND p.created_at <= ${input.to.toISOString()}::timestamp` : sql``}
      ${input.productId ? sql`AND p.product_id = ${input.productId}` : sql``}
      ${input.includeArchived ? sql`` : sql`AND p.archived_at IS NULL`}
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT ${limit + 1} OFFSET ${offset}
  `);
  const hasMore = rows.length > limit;
  const elaboraciones = (rows.slice(0, limit) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    instructionId: String(row.instructionId),
    instructionName: String(row.instructionName),
    productId: row.productId === null ? null : String(row.productId),
    productName: String(row.productName),
    pieces: Number(row.pieces),
    costCents: Number(row.costCents),
    wasteCostCents: Number(row.wasteCostCents),
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date(String(row.createdAt)).toISOString(),
    archivedAt: row.archivedAt === null ? null : row.archivedAt instanceof Date ? row.archivedAt.toISOString() : new Date(String(row.archivedAt)).toISOString(),
  }));
  return { elaboraciones, hasMore };
}

export async function archiveModuloProduction(
  organizationId: string,
  productionId: string,
  archived: boolean
): Promise<void> {
  const rows = await getDb().update(moduloInsumosProduction)
    .set({ archivedAt: archived ? new Date() : null })
    .where(and(
      eq(moduloInsumosProduction.organizationId, organizationId),
      eq(moduloInsumosProduction.id, productionId),
    ))
    .returning({ id: moduloInsumosProduction.id });
  if (!rows[0]) throw new ModuloInsumosError("production_not_found", "Elaboración no encontrada.");
}

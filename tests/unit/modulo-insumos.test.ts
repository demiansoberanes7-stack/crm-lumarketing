import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { proyectarInsumos, type LineaProyeccionInsumo } from "@/lib/modulo-insumos/calculo";
import { computeProductCost } from "@/lib/catalog/cost";

const root = path.resolve(import.meta.dirname, "../..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

const linea = (overrides: Partial<LineaProyeccionInsumo> = {}): LineaProyeccionInsumo => ({
  id: "moil_test",
  materialId: "moi_test",
  nombre: "Insumo de prueba",
  unidad: "kg",
  cantidadPorPieza: 1,
  precioUnidadCentavos: 100,
  mermaPorcentaje: 0,
  existenciaAntes: 1000,
  existenciaMinima: 10,
  ...overrides,
});

describe("Módulo Insumos + Instructivos", () => {
  it("reproduce la prueba de aceptación del manual con x = 500 botellas", () => {
    const fragancia = linea({
      id: "fragancia", nombre: "Fragancia", unidad: "l",
      cantidadPorPieza: 0.012, precioUnidadCentavos: 5000, mermaPorcentaje: 4, existenciaAntes: 20,
    });
    const activo = linea({
      id: "activo", nombre: "Componente activo", unidad: "kg",
      cantidadPorPieza: 0.075, precioUnidadCentavos: 3000, mermaPorcentaje: 5, existenciaAntes: 100,
    });
    const projection = proyectarInsumos([fragancia, activo], 500);

    expect(projection.lineas[0]!.usadoConMerma).toBeCloseTo(6.24, 4);
    expect(projection.lineas[1]!.usadoConMerma).toBeCloseTo(39.375, 4);
    expect(projection.lineas[0]!.necesarioEstandar).toBeCloseTo(6, 4);
    expect(projection.lineas[1]!.necesarioEstandar).toBeCloseTo(37.5, 4);
  });

  it("conserva precisión intermedia y obtiene costo y merma exactos para 500 piezas", () => {
    // Σ(q·p) = 2971.75 centavos y Σ(q·p·m) = 102.092 centavos por unidad:
    // 2971.75·500 = $14,858.75 y 102.092·500 = $510.46.
    const unitCostCents = 2971.75;
    const unitWasteCents = 102.092;
    const projection = proyectarInsumos([linea({
      cantidadPorPieza: unitCostCents / 10000,
      precioUnidadCentavos: 10000,
      mermaPorcentaje: (unitWasteCents / unitCostCents) * 100,
      existenciaAntes: 100000,
    })], 500);

    expect(projection.costoElaboracionCentavos).toBe(1_485_875);
    expect(projection.costoMermaCentavos).toBe(51_046);
  });

  it("no divide entre cero ni calcula con x vacía o líneas incompletas", () => {
    const empty = proyectarInsumos([], null);
    expect(empty.costoElaboracionCentavos).toBeNull();
    expect(empty.costoMermaCentavos).toBeNull();
    expect(empty.insumoLimitante).toBeNull();

    const incomplete = proyectarInsumos([linea({
      nombre: "Sin q", cantidadPorPieza: null, mermaPorcentaje: null, existenciaAntes: 0,
    })], 500);
    expect(incomplete.incompletos).toEqual(["Sin q"]);
    expect(incomplete.lineas[0]!.usadoConMerma).toBeNull();

    const zero = proyectarInsumos([linea({ cantidadPorPieza: 0, mermaPorcentaje: 0, existenciaAntes: 0 })], 0);
    expect(zero.lineas[0]!.porcentajeRestante).toBeNull();
  });

  it("clasifica insuficiente antes que mínimo y calcula piezas adicionales", () => {
    const projection = proyectarInsumos([linea({
      cantidadPorPieza: 1, precioUnidadCentavos: 100, mermaPorcentaje: 10,
      existenciaAntes: 32, existenciaMinima: 10,
    })], 30);
    expect(projection.lineas[0]!.usadoConMerma).toBeCloseTo(33, 4);
    expect(projection.lineas[0]!.existenciaRestante).toBeCloseTo(-1, 4);
    expect(projection.lineas[0]!.estado).toBe("insuficiente");
    expect(projection.lineas[0]!.piezasAdicionales).toBe(0);

    const low = proyectarInsumos([linea({
      cantidadPorPieza: 1, precioUnidadCentavos: 100, mermaPorcentaje: 10,
      existenciaAntes: 50, existenciaMinima: 30,
    })], 20);
    expect(low.lineas[0]!.estado).toBe("bajo_minimo");
    expect(low.lineas[0]!.piezasAdicionales).toBe(25);
  });

  it("identifica el insumo limitante", () => {
    const projection = proyectarInsumos([
      linea({ id: "a", nombre: "A", cantidadPorPieza: 1, mermaPorcentaje: 0, existenciaAntes: 100 }),
      linea({ id: "b", nombre: "B", cantidadPorPieza: 2, mermaPorcentaje: 0, existenciaAntes: 100 }),
    ], 10);
    expect(projection.insumoLimitante?.nombre).toBe("B");
    expect(projection.insumoLimitante?.piezas).toBe(50);
  });

  it("acumula el consumo de un mismo insumo repetido en el instructivo", () => {
    const projection = proyectarInsumos([
      linea({ id: "a", nombre: "Fragancia A", materialId: "moi_fragancia", cantidadPorPieza: 1, mermaPorcentaje: 0, existenciaAntes: 10 }),
      linea({ id: "b", nombre: "Fragancia B", materialId: "moi_fragancia", cantidadPorPieza: 1, mermaPorcentaje: 0, existenciaAntes: 10 }),
    ], 3);
    expect(projection.lineas[0]!.existenciaRestante).toBe(7);
    expect(projection.lineas[1]!.existenciaAntes).toBe(7);
    expect(projection.lineas[1]!.existenciaRestante).toBe(4);
  });

  it("agrega tablas nuevas con prefijo propio sin tocar esquemas existentes", () => {
    const schema = read("src", "lib", "modulo-insumos", "schema.ts");
    const migration = read("drizzle", "0102_modulo_insumos_instructivos.sql");
    for (const table of [
      "modulo_insumos_material", "modulo_insumos_instructive",
      "modulo_insumos_instruction_version", "modulo_insumos_production", "modulo_insumos_movement",
    ]) {
      expect(migration).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
      expect(schema).toContain(`"${table}"`);
    }
    expect(migration).not.toMatch(/ALTER TABLE "(catalog_product|product_cost_line|branch_inventory|stock)"/);
    expect(migration).not.toMatch(/DROP TABLE|DROP COLUMN/);
  });

  it("auto-inicializa sus tablas sin depender de reiniciar el contenedor", () => {
    const guard = read("src", "server", "modulo-insumos", "schema.ts");
    for (const table of [
      "modulo_insumos_material", "modulo_insumos_instructive",
      "modulo_insumos_instruction_version", "modulo_insumos_production", "modulo_insumos_movement",
    ]) {
      expect(guard).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(guard).toContain("CREATE UNIQUE INDEX IF NOT EXISTS modulo_insumos_production_org_idempotency_uq");
    expect(guard).not.toMatch(/ALTER TABLE "(catalog_product|product_cost_line|branch_inventory)"/);
    for (const route of [
      ["api", "modulo-insumos", "route.ts"],
      ["api", "modulo-insumos", "instructivos", "route.ts"],
      ["api", "modulo-insumos", "proyeccion", "route.ts"],
      ["api", "modulo-insumos", "elaboraciones", "route.ts"],
    ]) {
      expect(read("src", "app", ...route)).toContain("ensureModuloInsumosSchema()");
    }
  });

  it("protege contra la repetición de lote + insumo y no escribe en inventarios existentes", () => {
    const service = read("src", "server", "modulo-insumos", "service.ts");
    const schema = read("src", "lib", "modulo-insumos", "schema.ts");
    const migration = read("drizzle", "0102_modulo_insumos_instructivos.sql");
    expect(schema).toContain("modulo_insumos_movement_production_material_uq");
    expect(migration).toContain("modulo_insumos_production_org_idempotency_uq");
    expect(service).toContain("registerModuloProduction");
    expect(service).not.toContain("schema.catalogProduct.stock");
    expect(service).not.toContain("schema.branchInventory");
  });

  it("permite ajustar existencia y conserva un historial filtrable/archivable de elaboraciones", () => {
    const client = read("src", "components", "modulo-insumos", "modulo-insumos-client.tsx");
    const materialRoute = read("src", "app", "api", "modulo-insumos", "insumos", "[id]", "route.ts");
    const historyRoute = read("src", "app", "api", "modulo-insumos", "elaboraciones", "route.ts");
    const archiveRoute = read("src", "app", "api", "modulo-insumos", "elaboraciones", "[id]", "route.ts");
    const service = read("src", "server", "modulo-insumos", "service.ts");
    const migration = read("drizzle", "0104_modulo_insumos_production_archive.sql");
    expect(client).toContain("Editar cantidad de inventario de");
    expect(client).toContain("captura la existencia inicial de:");
    expect(client).toContain("[selectedInstructionId, piecesText, materials]");
    expect(client).toContain("Historial de elaboraciones");
    expect(client).toContain("Filtrar elaboraciones por producto");
    expect(client).toContain("Incluir archivadas");
    expect(materialRoute).toContain("targetQuantity");
    expect(historyRoute).toContain("listModuloProductions");
    expect(archiveRoute).toContain("archiveModuloProduction");
    expect(service).toContain('kind: initialized ? "adjustment" : "opening"');
    expect(service).toContain("export async function archiveModuloProduction");
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "archived_at"');
  });

  it("importa recetas como versión nueva y avisa, sin modificar la receta original", () => {
    const service = read("src", "server", "modulo-insumos", "service.ts");
    const client = read("src", "components", "modulo-insumos", "modulo-insumos-client.tsx");
    expect(service).toContain("importModuloInstruction");
    expect(service).toContain("sourceChanged");
    expect(service).toContain("version: 1");
    expect(service).not.toContain("replaceProductCosts");
    expect(client).toContain("La receta original del catálogo no se modificó");
  });

  it("calcula cambios de receta en lote, no con una consulta por instructivo", () => {
    const service = read("src", "server", "modulo-insumos", "service.ts");
    expect(service).toContain("const sourceHashes = await currentRecipeHashes(organizationId, sourceProductIds)");
    expect(service).toContain("LEFT JOIN product_cost_line c");
    expect(service).not.toContain("await currentRecipe(organizationId, String(row.productId))");
  });

  it("calcula cambios de receta en lote, no con una consulta por instructivo", () => {
    const service = read("src", "server", "modulo-insumos", "service.ts");
    expect(service).toContain("const sourceHashes = await currentRecipeHashes(organizationId, sourceProductIds)");
    expect(service).toContain("LEFT JOIN product_cost_line c");
    expect(service).not.toContain("await currentRecipe(organizationId, String(row.productId))");
  });

  it("mantiene el cálculo de costos existente intacto", () => {
    const view = computeProductCost(50_000, [
      { name: "Cera", quantity: 0.3, unit: "kg", unitPriceCents: 80_000 },
      { name: "Esencia", quantity: 2, unit: "pza", unitPriceCents: 5_000 },
    ]);
    expect(view.totals.totalCostCents).toBe(34_000);
    expect(view.totals.mixComparable).toBe(false);
    expect(view.totals.marginCents).toBe(16_000);
  });
});

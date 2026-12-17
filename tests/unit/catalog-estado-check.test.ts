import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INVENTARIO_ESTADOS } from "@/lib/catalog-schema";

const root = process.cwd();
const schema = readFileSync(path.join(root, "src/lib/db/schema.ts"), "utf8");
const migration = readFileSync(
  path.join(root, "drizzle/0135_catalog_product_estado_borrador.sql"),
  "utf8"
);

describe("R-12 — estado borrador del catálogo", () => {
  it("el catálogo Zod conserva borrador como estado canónico", () => {
    expect(INVENTARIO_ESTADOS).toContain("borrador");
  });

  it("el modelo Drizzle declara el CHECK con el mismo nombre", () => {
    expect(schema).toMatch(/check\(\s*"catalog_product_estado_check"/);
    for (const estado of INVENTARIO_ESTADOS) {
      expect(schema).toContain(`'${estado}'`);
    }
  });

  it("la migración recrea la restricción sin reescribir filas", () => {
    expect(migration).toContain(
      'DROP CONSTRAINT IF EXISTS "catalog_product_estado_check"'
    );
    expect(migration).toContain('ADD CONSTRAINT "catalog_product_estado_check"');
    for (const estado of INVENTARIO_ESTADOS) {
      expect(migration).toContain(`'${estado}'`);
    }
    expect(migration).not.toMatch(/UPDATE|DELETE|TRUNCATE/);
  });
});

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("retiro de marketing heredado", () => {
  it.each([
    "src/app/api/analytics/dashboard/route.ts",
    "src/app/api/analytics/ga4/test/route.ts",
    "src/app/api/ads/campaigns/route.ts",
    "src/app/api/google-ads/metrics/route.ts",
    "src/app/api/settings/capi/route.ts",
    "src/app/api/commercial/campaigns/route.ts",
    "src/app/api/commercial/marketplace-orders/route.ts",
    "src/app/api/commercial/service-costs/route.ts",
    "src/app/api/catalog/[id]/costs/route.ts",
  ])("no expone la superficie retirada %s", (file) => {
    expect(existsSync(path.join(root, file))).toBe(false);
  });

  it("las consultas activas de Comercial y dashboard no nombran tablas retiradas", () => {
    const activeQueries = [
      read("src/server/commercial/query.ts"),
      read("src/server/dashboard/query.ts"),
      read("src/server/dashboard/errors.ts"),
    ].join("\n");
    expect(activeQueries).not.toMatch(
      /schema\.(campaign|campaignInsight|adSet|adCreative|attributionEvent|conversionEvent|capiSettings|experiment|experimentVariant|marketplaceOrder|serviceCost|productCostLine)/
    );
  });

  it("la integración genérica solo permite reglas de automatización", () => {
    expect(read("src/server/integrations.ts")).toContain(
      'IntegrationProvider = "automation_rules"'
    );
    expect(read("src/server/integrations.ts")).not.toMatch(/ga4|google_ads|meta_ads/);
  });

  it("el SQL elimina las tablas legacy y conserva las capacidades de catálogo", () => {
    const migration = read("drizzle/0094_remove_marketing_legacy.sql");
    expect(migration).toContain('DROP TABLE IF EXISTS "campaign"');
    expect(migration).toContain('DROP TABLE IF EXISTS "marketplace_order"');
    expect(migration).toContain('DROP TABLE IF EXISTS "product_cost_line"');
    expect(migration).not.toContain('DROP TABLE IF EXISTS "catalog_product"');
    expect(migration).not.toContain('DROP TABLE IF EXISTS "product_image"');
  });
});

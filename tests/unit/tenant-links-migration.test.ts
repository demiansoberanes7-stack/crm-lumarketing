import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Las llaves entre negocios viven solo en la migración, porque Drizzle no escribe
 * reglas aplazadas. Aquí se comprueba que el dinero y el ciclo comercial sigan cubiertos.
 */
describe("llaves entre negocios (0197)", () => {
  const text = readFileSync("drizzle/0197_tenant_links.sql", "utf8");
  it.each([
    ["payment", "charge_id"], ["payment", "contact_id"], ["charge", "contact_id"], ["charge", "quote_id"], ["quote", "contact_id"],
    ["lead", "contact_id"], ["property_offer", "property_id"], ["conversation", "contact_id"], ["message", "conversation_id"], ["expense", "project_id"],
    ["quote", "lead_id"], ["expediente", "contact_id"], ["expense", "supplier_id"], ["contact_match", "contact_a_id"], ["contact_match", "contact_b_id"],
  ])("%s.%s no puede apuntar a otro negocio", (child, column) => {
    expect(text).toMatch(new RegExp(`\\('${child}', '${column}', '\\w+'\\)`));
  });
  it("se revisan al cerrar la transacción y no detienen el arranque", () => {
    expect(text).toContain("DEFERRABLE INITIALLY DEFERRED NOT VALID");
    expect(text).toContain("EXCEPTION WHEN foreign_key_violation");
    expect(text).not.toMatch(/\bDROP\b|\bDELETE FROM\b/i);
  });
});

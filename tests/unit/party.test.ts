import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { schema } from "@/lib/db";
import { partyFields, partyId } from "@/lib/party";
import { nameOrPhoneSearch } from "@/server/name-search";

describe("contacto o proveedor en un solo campo", () => {
  it("reparte el id en su columna y vacía la otra", () => {
    expect(partyFields("ct_1")).toEqual({ contactId: "ct_1", supplierId: null });
    expect(partyFields("sup_1")).toEqual({ contactId: null, supplierId: "sup_1" });
    expect(partyFields(null)).toEqual({ contactId: null, supplierId: null });
    expect(partyId({ contactId: null, supplierId: "sup_1" })).toBe("sup_1");
  });
});

describe("buscar por nombre mientras se escribe", () => {
  const params = (q: string) => {
    const where = nameOrPhoneSearch([schema.contact.name], schema.contact.phone, q);
    return where ? new PgDialect().sqlToQuery(where).params.filter((p) => String(p).startsWith("%")) : null;
  };
  it("pide todas las palabras, sin acentos y en cualquier orden", () => {
    expect(params("Pérez  ANA")).toEqual(["%perez%", "%ana%"]);
  });
  it("con números busca el teléfono por dígitos", () => {
    expect(params("664 123")).toEqual(["%664123%"]);
  });
  it("escribir solo signos no busca nada", () => {
    expect(params("%_")).toBeNull();
  });
});

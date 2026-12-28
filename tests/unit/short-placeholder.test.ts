import { describe, expect, it } from "vitest";
import { shortPlaceholder } from "@/lib/short-placeholder";

describe("texto de ayuda del buscador en el teléfono", () => {
  it.each([
    ["Buscar folio, cliente, producto, estado o monto…", "Buscar folio o cliente…"],
    ["Buscar título, LMK-…, ciudad, precio o estado…", "Buscar título o LMK-…"],
    ["Buscar proveedor, teléfono o RFC…", "Buscar proveedor…"],
    ["Buscar pago o gasto…", "Buscar pago o gasto…"],
    ["Buscar cita, contacto o fecha…", "Buscar cita o contacto…"],
  ])("%s", (full, short) => {
    expect(shortPlaceholder(full)).toBe(short);
  });
});

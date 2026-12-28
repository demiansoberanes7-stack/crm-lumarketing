import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RESERVED_SLUGS, SHORT_SLUG, slugCandidates, slugOf } from "@/lib/short-link";

describe("enlaces cortos", () => {
  it("sale del nombre, sin acentos ni signos y en palabras completas", () => {
    expect(slugOf("CASA EN VENTA | COL CAMINO VERDE, TIJUANA")).toBe("casa-en-venta-col-camino-verde-tijuana");
    expect(slugOf("Ñandú & Compañía")).toBe("nandu-compania");
    const long = slugOf("Departamento amueblado con vista al mar y dos estacionamientos en Playas de Tijuana");
    expect(long.length).toBeLessThanOrEqual(70);
    expect(long).toMatch(SHORT_SLUG);
  });
  it("nunca toma el nombre de una pantalla del CRM", () => {
    for (const folder of ["src/app", "src/app/(app)", "src/app/(auth)", "public"]) {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (entry.isDirectory() && SHORT_SLUG.test(entry.name)) expect(RESERVED_SLUGS, entry.name).toContain(entry.name);
      }
    }
    expect(existsSync("src/app/[advisorSlug]/page.tsx")).toBe(true);
    expect(slugCandidates(["Fotos"]).next().value).toBe("fotos-2");
    expect(slugCandidates(["Axel", "Axel Soberanes"]).next().value).toBe("axel");
    expect(slugCandidates(["🏠"]).next().value).toBe("catalogo");
  });
});

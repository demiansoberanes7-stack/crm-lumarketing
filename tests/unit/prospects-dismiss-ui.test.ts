import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const clientes = readFileSync(
  path.join(RAIZ, "src", "components", "contacts", "contacts-client.tsx"),
  "utf8"
);
const ruta = readFileSync(
  path.join(RAIZ, "src", "app", "api", "prospects", "dismiss", "route.ts"),
  "utf8"
);

describe("Clientes: estado comercial y descarte interno", () => {
  it("ofrece un filtro por estado dentro de Clientes", () => {
    expect(clientes).toContain('aria-label="Filtrar por estado"');
    expect(clientes).toContain('<option value="prospecto">Prospecto</option>');
    expect(clientes).toContain('<option value="cliente">Todos los clientes</option>');
    expect(clientes).toContain('<option value="activo">Cliente activo</option>');
    expect(clientes).toContain("params.set(\"estado\", estado)");
  });

  it("muestra el estado derivado en cada ficha", () => {
    expect(clientes).toContain('data-estado={c.estado ?? "prospecto"}');
    expect(clientes).toContain('c.estado === "cliente" ? `Cliente ${c.customerStatus ?? "activo"}` : "Prospecto"');
  });
});

describe("el contrato de la ruta de descarte", () => {
  it("restaurar se pide por query, no con body en un DELETE", () => {
    expect(ruta.match(/export const DELETE = withAuth/)).not.toBeNull();
    expect(ruta.match(/new URL\(req\.url\)/)).not.toBeNull();
    expect(ruta.match(/searchParams\.get\("contactId"\)/)).not.toBeNull();
    expect(ruta).not.toMatch(/DELETE[\s\S]{0,200}parseBody\(req/);
  });

  it("descartar es para cualquier miembro autenticado, no solo el dueño", () => {
    expect(ruta.match(/export const POST = withAuth/)).not.toBeNull();
    expect(ruta.match(/export const DELETE = withAuth/)).not.toBeNull();
    expect(ruta).not.toMatch(/export const (POST|DELETE) = withOwner/);
  });
});

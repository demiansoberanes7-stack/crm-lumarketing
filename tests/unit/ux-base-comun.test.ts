import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { breadcrumbsFor, isConnectionPage } from "@/config/nav";

const SRC = path.resolve(import.meta.dirname, "..", "..", "src");
const pantallas = ["components", "app"].flatMap((folder) =>
  readdirSync(path.join(SRC, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => path.join(folder, file))
);
const fuente = (file: string) => readFileSync(path.join(SRC, file), "utf8");
const etiquetas = (pathname: string) => breadcrumbsFor(pathname).map((crumb) => crumb.label);

describe("Base común de UX", () => {
  it("la ruta de Ajustes usa los nombres visibles, no los de la dirección", () => {
    expect(etiquetas("/settings/data-cleanup")).toEqual(["Ajustes", "Limpieza de Datos"]);
    expect(etiquetas("/settings/whatsapp")).toEqual(["Ajustes", "Conexiones", "WhatsApp · Zernio"]);
  });

  it("solo cuelgan de Conexiones las integraciones sin pestaña propia", () => {
    expect(isConnectionPage("/settings/waha")).toBe(true);
    expect(isConnectionPage("/settings/connections")).toBe(false);
    expect(isConnectionPage("/settings/email")).toBe(false);
    expect(isConnectionPage("/projects")).toBe(false);
  });

  it("ninguna pantalla usa la confirmación ni el aviso del navegador", () => {
    const native = /(?:^|[^\w.])(?:window\.)?(?:confirm|alert)\(/m;
    const found = pantallas.filter((file) => !file.endsWith(path.join("ui", "confirm.tsx")) && native.test(fuente(file)));
    expect(found).toEqual([]);
  });

  it("los estados usan los colores del sistema y no colores sueltos", () => {
    // Colores que identifican categorías o estrellas, no estados.
    const allowed = ["ops-overview.tsx", "suppliers-client.tsx"];
    const raw = /\b(?:text|bg|border)-(?:red|amber|orange|emerald|green|blue)-\d{2,3}\b/;
    const found = pantallas.filter((file) => !allowed.includes(path.basename(file)) && raw.test(fuente(file)));
    expect(found).toEqual([]);
  });

  it("el buscador de proveedores filtra lo que se dibuja", () => {
    const source = fuente(path.join("components", "suppliers", "suppliers-client.tsx"));
    expect(source).toContain("{visible.map((s) => (");
    expect(source).not.toContain("{suppliers.map((s) => (");
  });
});

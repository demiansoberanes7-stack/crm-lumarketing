import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const nav = readFileSync(path.join(RAIZ, "src", "config", "nav.ts"), "utf8");
const header = readFileSync(path.join(RAIZ, "src", "components", "app-header.tsx"), "utf8");

describe("Copiloto fusionado en Inicio", () => {
  it("el agente vive en Inicio y ya no está en el menú", () => {
    expect(nav).not.toContain('"/copiloto"');
    // La cabecera solo lleva lupa, campana y tema: a Inicio se llega por el menú.
    expect(nav).toContain('href: "/inicio"');
    expect(header).not.toContain('href="/inicio"');
  });

  it("la pantalla de chat y sus rutas existen", () => {
    expect(existsSync(path.join(RAIZ, "src", "app", "(app)", "copiloto"))).toBe(true);
    expect(existsSync(path.join(RAIZ, "src", "components", "inicio"))).toBe(true);
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "copilot", "chat"))).toBe(true);
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "copilot", "conversations"))).toBe(true);
  });

  it("se conserva la configuración dentro de Ajustes", () => {
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "copilot", "settings"))).toBe(true);
    expect(existsSync(path.join(RAIZ, "src", "components", "settings", "ai-provider-card.tsx"))).toBe(true);
  });
});

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const nav = readFileSync(path.join(RAIZ, "src", "config", "nav.ts"), "utf8");
const header = readFileSync(path.join(RAIZ, "src", "components", "app-header.tsx"), "utf8");

describe("Copiloto retirado de la navegación", () => {
  it("ya no aparece en el menú ni en la cabecera", () => {
    expect(nav).not.toContain('"/copiloto"');
    expect(header).not.toContain('href="/copiloto"');
  });

  it("la pantalla de chat y sus rutas ya no existen", () => {
    expect(existsSync(path.join(RAIZ, "src", "app", "(app)", "copiloto"))).toBe(false);
    expect(existsSync(path.join(RAIZ, "src", "components", "copilot"))).toBe(false);
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "copilot", "chat"))).toBe(false);
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "copilot", "conversations"))).toBe(false);
  });

  it("se conserva la configuración dentro de Ajustes porque otro módulo la usa", () => {
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "copilot", "settings"))).toBe(true);
    expect(existsSync(path.join(RAIZ, "src", "components", "settings", "copilot-client.tsx"))).toBe(true);
  });
});

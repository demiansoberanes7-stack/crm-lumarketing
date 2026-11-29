import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const nav = readFileSync(path.join(RAIZ, "src", "config", "nav.ts"), "utf8");

describe("Un solo calendario", () => {
  it("Citas es la única superficie de calendario en el menú", () => {
    expect(nav).toContain('href: "/bookings"');
    expect(nav).not.toContain('href: "/todo"');
  });

  it("el módulo Pendientes y sus rutas desaparecieron", () => {
    expect(existsSync(path.join(RAIZ, "src", "app", "(app)", "todo"))).toBe(false);
    expect(existsSync(path.join(RAIZ, "src", "components", "caltodo"))).toBe(false);
    expect(existsSync(path.join(RAIZ, "src", "app", "api", "caltodo"))).toBe(false);
    expect(existsSync(path.join(RAIZ, "src", "server", "caltodo"))).toBe(false);
  });

  it("la sincronización de citas con Google sigue cubierta", () => {
    const sync = readFileSync(
      path.join(RAIZ, "src", "server", "agenda", "bookings-sync.ts"),
      "utf8"
    );
    expect(sync).toContain('method: "DELETE"');
    expect(sync).toContain('method: "PATCH"');
    expect(sync).toContain('method: "POST"');
    expect(existsSync(path.join(RAIZ, "tests", "unit", "agenda-bookings-sync.test.ts"))).toBe(true);
  });
});

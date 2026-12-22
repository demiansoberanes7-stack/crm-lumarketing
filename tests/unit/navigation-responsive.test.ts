import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

describe("navegación global responsiva", () => {
  it("mantiene un control global para abrir el cajón móvil o expandir el rail", () => {
    const shell = read("src", "components", "app-shell.tsx");
    const header = read("src", "components", "app-header.tsx");
    const nav = read("src", "components", "app-nav.tsx");
    expect(shell).toContain("toggleNavigationFromHeader");
    expect(shell).toContain("onOpenDrawer={toggleNavigationFromHeader}");
    expect(shell).toContain("collapsed={navCollapsed}");
    expect(header).toContain('aria-label={navOpen ? "Cerrar menú de navegación" : "Abrir menú de navegación"}');
    expect(header).toContain('aria-label={navCollapsed ? "Abrir menú lateral" : "Contraer menú lateral"}');
    expect(nav).not.toContain("onToggleCollapsed");
  });

  it("Expedientes aplica márgenes y presenta una sola vista a la vez en móvil", () => {
    const page = read("src", "components", "expedientes", "expedientes-client.tsx");
    expect(page).toContain('className="flex min-h-0 flex-1 flex-col gap-3 p-3 sm:gap-4 sm:p-4 lg:flex-row lg:p-6"');
    expect(page).toContain('selected ? "hidden lg:flex" : "flex"');
    expect(page).toContain('selected ? "flex flex-col" : "hidden lg:block"');
  });
});

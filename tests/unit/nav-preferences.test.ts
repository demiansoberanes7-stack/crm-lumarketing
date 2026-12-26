import { describe, expect, it } from "vitest";
import { advisorSettingsModulesFor, ADMIN_ONLY_PATHS, breadcrumbsFor, EMPTY_NAV_PREFERENCES, NAV, navItemsFor, navSectionsFor, roleCanOpen, type NavPreferences } from "@/config/nav";
import { normalizeNavPreferences } from "@/server/nav-preferences";

describe("preferencias de módulos", () => {
  it("oculta y renombra módulos en la navegación", () => {
    const prefs: NavPreferences = {
      hidden: ["/catalog"],
      hiddenInboxChannels: [],
      labels: { "/pipeline": "Seguimiento" },
      hideSectionLabels: false,
      roleVisibility: {},
      devices: {},
    };
    const items = navSectionsFor({ agenda: true }, prefs).flatMap((section) => section.items);
    expect(items.some((item) => item.href === "/catalog")).toBe(false);
    expect(items.find((item) => item.href === "/pipeline")?.label).toBe("Seguimiento");
  });

  it("no ofrece ni abre a un asesor los módulos cuya API lo rechaza", () => {
    const hrefs = (role: string) => navItemsFor({ agenda: true }, EMPTY_NAV_PREFERENCES, role).map((item) => item.href);
    for (const { href } of NAV.filter((item) => item.adminOnly)) {
      expect(ADMIN_ONLY_PATHS).toContain(href);
      expect(hrefs("member")).not.toContain(href);
      expect(hrefs("admin")).toContain(href);
      expect(roleCanOpen("member", href, EMPTY_NAV_PREFERENCES, true)).toBe(false);
      expect(roleCanOpen("admin", href, EMPTY_NAV_PREFERENCES, true)).toBe(true);
    }
  });

  it("puede ocultar encabezados de grupo sin quitar sus módulos", () => {
    const sections = navSectionsFor({ agenda: true }, {
      hidden: [],
      hiddenInboxChannels: [],
      labels: {},
      hideSectionLabels: true,
      roleVisibility: {},
      devices: {},
    });
    expect(sections.some((section) => section.items.some((item) => item.href === "/catalog"))).toBe(true);
    expect(sections.every((section) => section.label === null)).toBe(true);
  });

  it("mantiene Ajustes visible aunque llegue como oculto y conserva breadcrumbs renombrados", () => {
    const prefs = normalizeNavPreferences({
      hidden: ["/settings", "/catalog", "/invalid"],
      labels: { "/catalog": "Propiedades", "/invalid": "No existe" },
      hideSectionLabels: false,
    });
    const items = navSectionsFor({ agenda: true }, prefs).flatMap((section) => section.items);
    expect(items.some((item) => item.href === "/settings")).toBe(true);
    expect(items.some((item) => item.href === "/catalog")).toBe(false);
    expect(prefs.labels).toEqual({ "/catalog": "Propiedades" });
    expect(breadcrumbsFor("/catalog", prefs)[0]?.label).toBe("Propiedades");
  });

  it("muestra por defecto todas las bandejas y conserva sólo ocultaciones válidas por negocio", () => {
    expect(normalizeNavPreferences({}).hiddenInboxChannels).toEqual([]);
    expect(normalizeNavPreferences({ hiddenInboxChannels: ["email", "messenger", "messenger", "otro", null] }).hiddenInboxChannels).toEqual(["email", "messenger"]);
  });

  it("filtra módulos por rol en menú y normaliza la visibilidad guardada", () => {
    const prefs = normalizeNavPreferences({
      roleVisibility: {
        "/catalog": "admin",
        "/expedientes": "member",
        "/settings": "member",
        "/invalid": "admin",
        "/lab": "otro",
      },
    });
    expect(prefs.roleVisibility).toEqual({ "/catalog": "admin", "/expedientes": "member" });
    const rutas = (role: string) => navSectionsFor({ agenda: true }, prefs, role)
      .flatMap((section) => section.items)
      .map((item) => item.href);
    expect(rutas("admin")).toContain("/catalog");
    expect(rutas("admin")).not.toContain("/expedientes");
    expect(rutas("member")).toContain("/expedientes");
    expect(rutas("member")).not.toContain("/catalog");
    expect(rutas("owner")).toContain("/catalog");
    expect(rutas("member")).toContain("/settings");
    expect(navSectionsFor({ agenda: true }, prefs).flatMap((s) => s.items).some((i) => i.href === "/catalog")).toBe(true);
  });

  it("guarda en qué dispositivo sale cada módulo sin quitarlo del menú del otro", () => {
    const prefs = normalizeNavPreferences({
      devices: { "/catalog": "mobile", "/lab": "desktop", "/settings": "mobile", "/invalid": "mobile", "/quotes": "tableta" },
    });
    expect(prefs.devices).toEqual({ "/catalog": "mobile", "/lab": "desktop" });
    const items = navItemsFor({ agenda: true }, prefs);
    expect(items.find((item) => item.href === "/catalog")?.device).toBe("mobile");
    expect(items.find((item) => item.href === "/quotes")?.device).toBeUndefined();
    expect(normalizeNavPreferences({}).devices).toEqual({});
  });

  it("solo habilita al asesor las pestañas de configuración activadas por el propietario", () => {
    const base = normalizeNavPreferences({});
    expect(advisorSettingsModulesFor("member", base, true)).toEqual([]);
    const enabled = normalizeNavPreferences({ roleVisibility: { "/settings/ficha": "member", "/settings/calendar": "member" } });
    expect(advisorSettingsModulesFor("member", enabled, true).map((module) => module.href)).toEqual([
      "/settings/ficha",
      "/settings/calendar",
    ]);
    expect(advisorSettingsModulesFor("member", enabled, false).map((module) => module.href)).toEqual([
      "/settings/ficha",
    ]);
  });
});

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { settingsSections, type SettingsAccess } from "@/components/settings/settings-nav";
import { ADMIN_SETTINGS_PATHS, EMPTY_NAV_PREFERENCES } from "@/config/nav";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const roles = readFileSync(path.join(RAIZ, "src", "components", "settings", "roles-permissions-client.tsx"), "utf8");
const access = (change: Partial<SettingsAccess>): SettingsAccess => ({
  role: "owner", agenda: true, notifications: true, audit: true, globalChannel: true, operator: true, saas: false, plan: false, navPreferences: EMPTY_NAV_PREFERENCES, ...change,
});
const hrefs = (change: Partial<SettingsAccess>) => settingsSections(access(change)).flatMap((section) => section.tabs.map((tab) => tab.href));

describe("Ajustes unificado", () => {
  it("cabe en ocho apartados sin perder ninguna pantalla", () => {
    expect(settingsSections(access({})).map((section) => section.label)).toEqual(
      ["Mi negocio", "Mi panel", "Equipo y permisos", "Notificaciones", "Agente IA", "Conexiones", "Sistema", "Mi cuenta"]);
    const all = hrefs({});
    expect(new Set(all).size).toBe(all.length);
    for (const page of ["branding", "business", "modules", "inventory", "ficha", "agent", "roles", "pipelines", "consents", "connections", "integrations",
      "portales", "email", "calendar", "webhooks", "notifications", "diagnostics", "data-cleanup", "security", "performance", "monitoreo-web"]) {
      expect(all, page).toContain(`/settings/${page}`);
      expect(existsSync(path.join(RAIZ, "src", "app", "(app)", "settings", page)), page).toBe(true);
    }
  });

  it("el panel SaaS solo sale a quien opera la instancia, y «Mi plan» a quien tiene plan", () => {
    expect(hrefs({ saas: true })).toContain("/settings/saas");
    expect(hrefs({ saas: true, operator: false })).not.toContain("/settings/saas");
    expect(hrefs({ plan: true })).toContain("/settings/plan");
    expect(hrefs({ plan: true, role: "admin" })).not.toContain("/settings/plan");
  });

  it("administración no ve lo que es solo del propietario", () => {
    const admin = hrefs({ role: "admin", operator: false, globalChannel: false });
    for (const page of ["modules", "inventory", "agent", "connections", "webhooks", "diagnostics", "data-cleanup", "security", "performance", "monitoreo-web"]) {
      expect(admin, page).not.toContain(`/settings/${page}`);
    }
    for (const page of ["business", "roles", "pipelines", "consents", "email", "google", "notifications"]) expect(admin, page).toContain(`/settings/${page}`);
  });

  it("administración puede abrir todas las pestañas que ve", () => {
    for (const page of hrefs({ role: "admin", operator: false })) expect(ADMIN_SETTINGS_PATHS, page).toContain(page);
  });

  it("el dueño de un negocio cliente no ve la operación de la instancia", () => {
    const client = hrefs({ operator: false, globalChannel: false });
    expect(client).not.toContain("/settings/security");
    expect(client).not.toContain("/settings/performance");
    expect(client).toContain("/settings/diagnostics");
  });

  it("un asesor solo ve lo habilitado y su calendario", () => {
    expect(hrefs({ role: "member", operator: false, globalChannel: false })).toEqual(["/settings/cuenta", "/settings/google"]);
  });

  it("la matriz muestra permisos diferenciados para propietario, administrador y miembro", () => {
    expect(roles).toContain("data-roles-matrix");
    expect(roles).toContain("owner: true");
    expect(roles).toContain("admin: true");
    expect(roles).toContain("member: false");
  });
});

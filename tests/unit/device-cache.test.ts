import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { deviceCacheEnabled } from "@/server/device-cache";

const root = join(__dirname, "../..");

type Rules = {
  isAppPage(pathname: string): boolean;
  isCopyablePage(pathname: string): boolean;
  isCopyableRead(pathname: string): boolean;
  saveableLabel(method: string, pathname: string): string | null;
  isHealthyHtml(html: string): boolean;
  summarize(contentType: string, text: string): string;
};
const rules = runInNewContext(`${readFileSync(join(root, "public/sw.js"), "utf8")}
;({ isAppPage, isCopyablePage, isCopyableRead, saveableLabel, isHealthyHtml, summarize })`, {
  self: { addEventListener: () => undefined },
}) as Rules;

describe("copia en el dispositivo", () => {
  it("conoce todas las pantallas con sesión y ninguna pública", () => {
    const pages = readdirSync(join(root, "src/app/(app)"), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    for (const page of pages) expect(rules.isAppPage(`/${page.name}`), page.name).toBe(true);
    for (const path of ["/", "/login", "/c/negocio", "/l/oferta", "/embed/webchat", "/un-asesor"]) {
      expect(rules.isAppPage(path), path).toBe(false);
    }
  });

  it("no copia Ajustes, claves ni respaldos", () => {
    for (const path of [
      "/api/settings/whatsapp", "/api/settings/ai", "/api/settings/team/otra", "/api/integrations/ga4",
      "/api/admin/backups", "/api/auth/get-session", "/api/connect/user-token", "/api/events", "/login",
    ]) expect(rules.isCopyableRead(path), path).toBe(false);
    expect(rules.isCopyablePage("/settings/connections")).toBe(false);
    for (const path of ["/api/contacts", "/api/conversations/cv_1/messages", "/api/settings/team"]) {
      expect(rules.isCopyableRead(path), path).toBe(true);
    }
  });

  it("aparta lo que la persona captura, no los borrados ni las consultas", () => {
    expect(rules.saveableLabel("POST", "/api/conversations/cv_1/messages")).toBe("Mensaje");
    expect(rules.saveableLabel("PATCH", "/api/contacts/ct_1")).toBe("Contacto");
    expect(rules.saveableLabel("POST", "/api/debts/db_1/payments")).toBe("Pago");
    expect(rules.saveableLabel("PUT", "/api/hojas/hj_1")).toBe("Hoja de cálculo");
    for (const [method, path] of [
      ["DELETE", "/api/contacts/ct_1"], ["POST", "/api/contacts/import"], ["POST", "/api/volantes/pdf"],
      ["PATCH", "/api/conversations/cv_1"], ["PUT", "/api/catalog/landing"], ["PUT", "/api/settings/ai"], ["POST", "/api/broadcasts/bc_1/start"],
    ] as const) expect(rules.saveableLabel(method, path), `${method} ${path}`).toBeNull();
  });

  it("no guarda una pantalla que falló a medias", () => {
    expect(rules.isHealthyHtml('<html><template data-dgst="BAILOUT_TO_CLIENT_SIDE_RENDERING"></template></html>')).toBe(true);
    expect(rules.isHealthyHtml('<html><template data-dgst="123456"></template></html>')).toBe(false);
    expect(rules.isHealthyHtml('<html><script>$RX("B:0","123456")</script></html>')).toBe(false);
    expect(rules.isHealthyHtml("<html><body>cortada")).toBe(false);
  });

  it("resume lo escrito para reconocerlo en la lista", () => {
    expect(rules.summarize("application/json", JSON.stringify({ contactId: "ct_1", name: "Ana  Ruiz", phone: "662 000" }))).toBe("Ana Ruiz · 662 000");
    expect(rules.summarize("application/json", "no es json")).toBe("");
    expect(rules.summarize("multipart/form-data; boundary=x", "x")).toBe("");
    expect(rules.summarize("application/json", JSON.stringify({ text: "a".repeat(300) }))).toHaveLength(120);
  });

  it("solo se enciende en producción y se puede apagar", () => {
    expect(deviceCacheEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(deviceCacheEnabled({ NODE_ENV: "production", DEVICE_CACHE: "on" })).toBe(true);
    expect(deviceCacheEnabled({ NODE_ENV: "development", DEVICE_CACHE: "on" })).toBe(false);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { trackingSchema } from "@/lib/web-tracking";

const source = readFileSync("public/widget/origen.js", "utf8");
type Origen = { datos: () => Record<string, string> | null; permitir: () => void; negar: () => void };

/** Un navegador mínimo: `local` sobrevive a la pestaña; `session` no. */
function open(search: string, local: Map<string, string>, session = new Map<string, string>(), now = Date.now()): Origen {
  const storage = (map: Map<string, string>) => ({ getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) });
  const window: Record<string, unknown> = { location: { search, pathname: "/casas" }, localStorage: storage(local), sessionStorage: storage(session) };
  new Function("window", "document", "Date", source)(window, { currentScript: null }, { now: () => now });
  return window.ArveoOrigen as Origen;
}
const CAMPAIGN = "?utm_source=google&utm_campaign=preventa&gclid=abc123&otro=x";
const DAY = 86_400_000;

describe("origen de la visita en sitios propios", () => {
  it("lee UTM e identificador de clic, y nada más", () => {
    const seen = open(CAMPAIGN, new Map()).datos();
    expect(seen).toEqual({ utm_source: "google", utm_campaign: "preventa", click_id: "abc123", click_id_type: "gclid", path: "/casas" });
    expect(trackingSchema.parse(seen)).toEqual(seen);
  });
  it("sin permiso solo la recuerda en la misma pestaña", () => {
    const local = new Map<string, string>(); const tab = new Map<string, string>();
    open(CAMPAIGN, local, tab);
    expect(open("", local, tab).datos()?.utm_campaign).toBe("preventa");
    expect(open("", local).datos()).toBeNull();
    expect(local.size).toBe(0);
  });
  it("con permiso dura 90 días y al negarlo se borra", () => {
    const local = new Map<string, string>(); const now = Date.now();
    open(CAMPAIGN, local, undefined, now).permitir();
    expect(open("", local, undefined, now + 89 * DAY).datos()?.click_id).toBe("abc123");
    open("", local, undefined, now).negar();
    expect(open("", local, undefined, now).datos()).toBeNull();
    open(CAMPAIGN, local, undefined, now).permitir();
    expect(open("", local, undefined, now + 91 * DAY).datos()).toBeNull();
  });
  it("una campaña nueva reemplaza a la anterior", () => {
    const tab = new Map<string, string>();
    open(CAMPAIGN, new Map(), tab);
    expect(open("?utm_campaign=renta", new Map(), tab).datos()).toEqual({ utm_campaign: "renta", path: "/casas" });
  });
  it("un dato raro no impide recibir la solicitud", () => {
    expect(trackingSchema.parse({ click_id_type: "inventado" })).toBeNull();
    expect(trackingSchema.parse("x")).toBeNull();
  });
  it("el plugin lleva el mismo archivo", () => {
    expect(readFileSync("plugin/lumark-connect/assets/lumark-origen.js", "utf8")).toBe(source);
  });
});

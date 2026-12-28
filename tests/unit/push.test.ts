import { createECDH, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { DEFAULT_PUSH, describeDevice, subscriptionSchema, wantsPush } from "@/lib/notifications/push";
import { preferenceSchema, ruleSchema } from "@/lib/notifications/catalog";
import { pushEndpointAllowed } from "@/server/notifications/push";

describe("avisos al celular", () => {
  it("solo llama a los servicios de avisos conocidos", () => {
    for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?token=x"]) expect(pushEndpointAllowed(ok), ok).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.malo.test/x", "https://127.0.0.1/x", "https://malo.test/?fcm.googleapis.com", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://evilpush.apple.com/x"]) expect(pushEndpointAllowed(bad), bad).toBe(false);
  });
  it("respeta lo que cada quien silenció, menos lo crítico", () => {
    expect(wantsPush(DEFAULT_PUSH, "lead.created", "media")).toBe(true);
    expect(wantsPush(DEFAULT_PUSH, "lead.stage_changed", "informativa")).toBe(false);
    const muted = { ...DEFAULT_PUSH, mutedEvents: ["lead.created" as const] };
    expect(wantsPush(muted, "lead.created", "alta")).toBe(false);
    expect(wantsPush(muted, "lead.created", "critica")).toBe(true);
    expect(wantsPush({ ...DEFAULT_PUSH, mobile: false, desktop: false }, "lead.created", "critica")).toBe(false);
  });
  it("reconoce el aparato sin guardar versiones", () => {
    expect(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1")).toEqual({ system: "iPhone", browser: "Safari", kind: "movil" });
    expect(describeDevice("Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36")).toEqual({ system: "Android", browser: "Chrome", kind: "movil" });
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/143.0 Safari/537.36 Edg/143.0")).toEqual({ system: "Windows", browser: "Edge", kind: "escritorio" });
    expect(describeDevice("")).toEqual({ system: "Otro sistema", browser: "Otro navegador", kind: "escritorio" });
  });
  it("valida la suscripción que manda el navegador", () => {
    const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
    const good = { endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") } };
    expect(subscriptionSchema.safeParse(good).success).toBe(true);
    expect(subscriptionSchema.safeParse({ ...good, keys: { ...good.keys, auth: "x" } }).success).toBe(false);
  });
  it("lo guardado antes sigue siendo válido y rechaza zonas inventadas", () => {
    expect(preferenceSchema.parse({ minPriority: "media", mutedModules: [], schedule: null })).toMatchObject({ mutedEvents: [], timezone: null });
    expect(preferenceSchema.safeParse({ minPriority: "media", mutedModules: [], schedule: null, timezone: "Marte/Olimpo" }).success).toBe(false);
    expect(ruleSchema.shape.channels.parse(undefined)).toEqual(["email", "push"]);
  });
  it("un aviso solo abre pantallas del CRM", () => {
    const { noticeUrl } = runInNewContext(`${readFileSync("public/sw.js", "utf8")};({ noticeUrl })`, { URL, self: { addEventListener: () => undefined, location: { origin: "https://crm.test", search: "" } } }) as { noticeUrl(href: unknown): string };
    expect(noticeUrl("/contacts?contact=1")).toBe("https://crm.test/contacts?contact=1");
    for (const bad of ["//malo.test/x", "https://malo.test", "javascript:alert(1)", "/api/auth/sign-out", "/login", null]) expect(noticeUrl(bad), String(bad)).toBe("https://crm.test/notificaciones");
  });
  it("la alarma repetida vuelve a sonar y no se amontona", async () => {
    const shown: { title: string; options: { tag: string; requireInteraction?: boolean } }[] = [];
    const closed: string[] = [];
    const registration = {
      getNotifications: async () => shown.map(({ options }) => ({ tag: options.tag, close: () => closed.push(options.tag) })),
      showNotification: async (title: string, options: { tag: string }) => { shown.push({ title, options }); },
    };
    const { showNotice } = runInNewContext(`${readFileSync("public/sw.js", "utf8")};({ showNotice })`, { URL, self: { addEventListener: () => undefined, registration, navigator: {}, location: { origin: "https://crm.test", search: "" } } }) as { showNotice(event: unknown): Promise<void> };
    const send = (data: object) => showNotice({ data: { json: () => data } });
    await send({ title: "Tarea vencida", tag: "task.overdue:1" });
    await send({ title: "Recordatorio", tag: "reminder.due:1", ring: 1 });
    await send({ title: "Recordatorio", tag: "reminder.due:1", ring: 2 });
    // iPhone no hace ruido al sustituir uno con la misma etiqueta.
    expect(shown.map(({ options }) => options.tag)).toEqual(["task.overdue:1", "reminder.due:1#1", "reminder.due:1#2"]);
    expect(closed).toEqual(["reminder.due:1#1"]);
    expect(shown.map(({ options }) => options.requireInteraction ?? false)).toEqual([false, true, true]);
  });
});

describe("cifrado del aviso", () => {
  it("lo que sale solo lo puede leer el dispositivo", async () => {
    const { generateRequestDetails, generateVAPIDKeys } = await import("web-push");
    const { createRequire } = await import("node:module");
    const ece = createRequire(createRequire(import.meta.url).resolve("web-push"))("http_ece");
    const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
    const auth = randomBytes(16).toString("base64url");
    const request = generateRequestDetails({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: ecdh.getPublicKey("base64url"), auth } }, "hola", { vapidDetails: { subject: "https://crm.test", ...generateVAPIDKeys() }, TTL: 60, topic: "a" });
    expect(String(request.body)).not.toContain("hola");
    expect(ece.decrypt(request.body, { version: "aes128gcm", privateKey: ecdh, authSecret: auth }).toString()).toBe("hola");
    expect(request.headers.TTL).toBe(60);
  });
});

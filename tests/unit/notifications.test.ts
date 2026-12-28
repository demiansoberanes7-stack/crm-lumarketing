import { describe, expect, it, vi } from "vitest";
import { conditionSchema, EVENT_TYPES, eventDefinition, ruleSchema, scheduleSchema, type RuleInput, type RuleRecipients } from "@/lib/notifications/catalog";
import { describeRule, humanMinutes } from "@/lib/notifications/describe";
import { isWithin, nextAllowed } from "@/lib/notifications/schedule";
import { diagnosticMetadata } from "@/server/diagnostics/redact";
import { DEFAULT_RULES } from "@/server/notifications/defaults";
import { deliverAt, matches, wants } from "@/server/notifications/engine";
import { eventData, eventFromDiagnostic, eventFromWebhook, routePattern } from "@/server/notifications/events";
import { notificationsEnabled, parseNotificationsFlag } from "@/server/notifications/flag";
import { pickRecipients } from "@/server/notifications/recipients";
import type { Subject } from "@/server/notifications/subjects";

const TZ = "America/Tijuana";
const WORK = { days: [1, 2, 3, 4, 5], from: "09:00", to: "18:00" };
const base = {
  name: "Regla de prueba", eventType: "quote.accepted", priority: "alta",
  recipients: { responsible: true, admins: false, groupIds: [], userIds: [] },
};
const issues = (input: unknown) => {
  const parsed = ruleSchema.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};

describe("bandera", () => {
  it("está encendida salvo que se apague", () => {
    vi.stubEnv("NOTIFICATIONS", undefined);
    expect(notificationsEnabled()).toBe(true);
    vi.unstubAllEnvs();
    expect(parseNotificationsFlag(" ON ")).toBe(true);
    expect(parseNotificationsFlag("off")).toBe(false);
    expect(parseNotificationsFlag(" No ")).toBe(false);
  });
});

describe("reglas", () => {
  it("acepta una regla mínima y completa los valores por defecto", () => {
    expect(ruleSchema.parse(base)).toMatchObject({ match: "all", minCount: 1, cooldownMinutes: 30, maxPerDay: 20, active: true, schedule: null });
  });
  it("rechaza lo que no tiene sentido con un mensaje entendible", () => {
    expect(issues({ ...base, eventType: "no.existe" })).toContain("Evento desconocido");
    expect(issues({ ...base, conditions: [{ field: "password", operator: "eq", value: "x" }] })).toContain("Ese dato no existe en el evento elegido");
    expect(issues({ ...base, conditions: [{ field: "total", operator: "gt", value: "mucho" }] })).toContain("Escribe un número");
    expect(issues({ ...base, eventType: "lead.lost", conditions: [{ field: "lossReason", operator: "gt", value: "precio" }] })).toContain("Ese dato solo se compara con igual o distinto");
    expect(issues({ ...base, minCount: 3 })).toContain("Indica en cuántos minutos deben repetirse");
    expect(issues({ ...base, eventType: "conversation.unanswered" })).toContain("Indica el plazo");
    expect(issues({ ...base, thresholdMinutes: 5 })).toContain("Este evento no usa plazo");
    // Solo lo que puede avisar al momento acepta 0; «sin respuesta» necesita un plazo.
    expect(issues({ ...base, eventType: "conversation.message", thresholdMinutes: 0 })).toEqual([]);
    expect(issues({ ...base, eventType: "conversation.message" })).toContain("Indica el plazo");
    expect(issues({ ...base, eventType: "conversation.unanswered", thresholdMinutes: 0 })).toContain("Indica el plazo");
    expect(issues({ ...base, recipients: { responsible: false } })).toContain("Elige al menos un destinatario");
    expect(scheduleSchema.safeParse({ days: [1], from: "18:00", to: "09:00" }).success).toBe(false);
    expect(conditionSchema.safeParse({ field: "total", operator: "like", value: 1 }).success).toBe(false);
  });
  it("todas las reglas incluidas son válidas", () => {
    for (const { type, ...rule } of DEFAULT_RULES) {
      const event = eventDefinition(type);
      expect(issues({ ...rule, eventType: type, priority: event.priority, thresholdMinutes: event.threshold?.defaultMinutes }), type).toEqual([]);
    }
    expect(new Set(DEFAULT_RULES.map((rule) => rule.type)).size).toBe(DEFAULT_RULES.length);
  });
  it("combina condiciones con Y / O y no afirma nada sin el dato", () => {
    const big = { field: "total", operator: "gte", value: 100 } as const;
    const text = { field: "canal", operator: "eq", value: "WhatsApp" } as const;
    expect(matches([], "all", {})).toBe(true);
    expect(matches([big, text], "all", { total: 100, canal: "whatsapp" })).toBe(true);
    expect(matches([big, text], "all", { total: 99, canal: "whatsapp" })).toBe(false);
    expect(matches([big, text], "any", { total: 99, canal: "whatsapp" })).toBe(true);
    expect(matches([{ field: "total", operator: "ne", value: 5 }], "all", {})).toBe(false);
  });
  it("se explica en palabras", () => {
    const rule: RuleInput = ruleSchema.parse({ ...base, conditions: [{ field: "total", operator: "gt", value: 100_000_000 }], schedule: WORK, recipients: { ...base.recipients, groupIds: ["g1"] } });
    const text = describeRule(rule, { groups: { g1: "Ventas" }, users: {} });
    expect(text).toContain("la persona responsable y el grupo Ventas");
    expect(text).toContain("Monto es mayor que $1,000,000.00");
    expect(text).toContain("de lunes a viernes, de 09:00 a 18:00");
    expect(humanMinutes(1)).toBe("1 minuto");
    expect(humanMinutes(2880)).toBe("2 días");
  });
});

describe("horarios", () => {
  // Viernes 25 dic 2026, 20:00 en Tijuana (UTC-8).
  const friday = new Date("2026-12-26T04:00:00Z");
  it("espera al siguiente inicio, en la hora del negocio", () => {
    expect(isWithin(WORK, friday, TZ)).toBe(false);
    expect(nextAllowed(WORK, friday, TZ).toISOString()).toBe("2026-12-28T17:00:00.000Z");
    const monday = new Date("2026-12-28T18:00:00Z");
    expect(nextAllowed(WORK, monday, TZ)).toBe(monday);
    expect(nextAllowed(null, friday, TZ)).toBe(friday);
  });
  it("un solo día a la semana, ya pasado, espera a la semana siguiente", () => {
    expect(nextAllowed({ days: [5], from: "09:00", to: "10:00" }, friday, TZ).toISOString()).toBe("2027-01-01T17:00:00.000Z");
  });
  it("respeta el horario de la regla y el de la persona; si nunca coinciden, manda la persona", () => {
    const person = { days: [1, 2], from: "12:00", to: "20:00" };
    expect(deliverAt(friday, TZ, WORK, person).toISOString()).toBe("2026-12-28T20:00:00.000Z");
    const never = { days: [6], from: "09:00", to: "10:00" };
    expect(deliverAt(friday, TZ, WORK, never)).toEqual(nextAllowed(never, friday, TZ));
  });
});

describe("destinatarios", () => {
  const team = [{ userId: "dueña", role: "owner" }, { userId: "admin", role: "admin" }, { userId: "maria", role: "member" }, { userId: "pedro", role: "member" }];
  const subject: Subject = { label: "Cliente", href: null, contactId: "ct_1", owners: ["maria"] };
  const pick = (recipients: Partial<RuleRecipients>, extra: Partial<Parameters<typeof pickRecipients>[0]> = {}) =>
    pickRecipients({ recipients: { responsible: false, admins: false, groupIds: [], userIds: [], ...recipients }, groupMembers: [], team, subject, actorUserId: null, ...extra });

  it("un asesor nunca recibe lo de otro, aunque la regla o el grupo lo incluyan", () => {
    expect(pick({ userIds: ["pedro", "maria"] })).toEqual(["maria"]);
    expect(pick({ groupIds: ["g"] }, { groupMembers: ["pedro", "maria"] })).toEqual(["maria"]);
  });
  it("finanzas solo llega a administración", () => {
    expect(pick({ responsible: true }, { subject: { ...subject, adminOnly: true } })).toEqual(["dueña", "admin"]);
  });
  it("sin nadie que pueda verlo, avisa a administración", () => {
    expect(pick({ responsible: true }, { subject: { ...subject, owners: [] } })).toEqual(["dueña", "admin"]);
    expect(pick({ userIds: ["pedro"] })).toEqual(["dueña", "admin"]);
    expect(pick({ userIds: ["ya-no-esta"] })).toEqual(["dueña", "admin"]);
  });
  it("no avisa a quien hizo el cambio", () => {
    expect(pick({ responsible: true }, { actorUserId: "maria" })).toEqual([]);
    expect(pick({ admins: true }, { actorUserId: "admin" })).toEqual(["dueña"]);
  });
  it("un evento sin registro sí puede llegar a quien administración elija", () => {
    expect(pick({ userIds: ["pedro"] }, { subject: { label: "correo", href: null, contactId: null, owners: [], open: true } })).toEqual(["pedro"]);
  });
  it("lo crítico no se silencia", () => {
    const quiet = { minPriority: "critica", mutedModules: ["bandeja"], schedule: null, mutedEvents: [], timezone: null } as const;
    expect(wants({ ...quiet, mutedModules: ["bandeja"], mutedEvents: [] }, "bandeja", "alta")).toBe(false);
    expect(wants({ ...quiet, mutedModules: ["bandeja"], mutedEvents: [] }, "bandeja", "critica")).toBe(true);
  });
});

describe("eventos", () => {
  it("solo guardan los datos declarados y sin claves", () => {
    expect(eventData("lead.stage_changed", { toStageName: "Cita", text: "mensaje privado", phone: "664" })).toEqual({ toStageName: "Cita" });
    expect(JSON.stringify(eventData("system.error", { errorCode: "token=abc123" }))).not.toContain("abc123");
  });
  it("ningún evento declara un dato personal o secreto", () => {
    for (const type of EVENT_TYPES) expect(Object.keys(eventDefinition(type).fields).join()).not.toMatch(/phone|email|text|body|token|secret|password/i);
  });
  it("aprovechan los que el CRM ya publica", () => {
    expect(eventFromWebhook("lead.created", { contactId: "ct_1", lead: {} })?.subject).toEqual({ type: "contact", id: "ct_1" });
    expect(eventFromWebhook("message.inbound", { conversationId: "cv_1" })).toBeNull();
  });
  it("agrupan los errores por ruta, no por registro", () => {
    expect(routePattern("GET /api/contacts/ct_abc123XYZ/notes")).toBe("GET /api/contacts/:id/notes");
    const event = eventFromDiagnostic({ source: "api", code: "api_failed", errorCode: "42P01", metadata: { operation: "GET /api/contacts/ct_abc123XYZ" } });
    expect(event).toMatchObject({ type: "system.error", subject: { type: "route", id: "GET /api/contacts/:id" } });
    expect(eventFromDiagnostic({ source: "lab", code: "ai_failed", metadata: {} })).toBeNull();
    expect(eventFromDiagnostic({ source: "meta", code: "connection_saved", metadata: {} })).toBeNull();
  });
  it("el diagnóstico conserva la ruta del error, sin parámetros", () => {
    expect(diagnosticMetadata({ operation: "GET /api/contacts/ct_1" })).toEqual({ operation: "GET /api/contacts/ct_1" });
    expect(diagnosticMetadata({ operation: "GET /api/x?token=abc" })).toEqual({});
  });
});

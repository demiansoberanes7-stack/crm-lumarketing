import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { operationSchema } from "@/lib/admin-operations";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

describe("operaciones permitidas del panel SaaS", () => {
  it("acepta solo probes de integración enumerados", () => {
    expect(operationSchema.safeParse({
      action: "test_integration",
      organizationId: "org_1",
      provider: "ga4",
    }).success).toBe(true);
    expect(operationSchema.safeParse({
      action: "test_integration",
      organizationId: "org_1",
      provider: "unknown_provider",
    }).success).toBe(false);
  });

  it("rechaza comandos o campos libres y exige confirmación explícita para reprocesar", () => {
    expect(operationSchema.safeParse({
      action: "test_integration",
      organizationId: "org_1",
      provider: "ga4",
      sql: "DROP TABLE contact",
    }).success).toBe(false);
    expect(operationSchema.safeParse({
      action: "reprocess_failed_webhook",
      organizationId: "org_1",
      eventId: "evt_1",
      confirmation: "REPROCESSAR",
    }).success).toBe(true);
    expect(operationSchema.safeParse({
      action: "reprocess_failed_webhook",
      organizationId: "org_1",
      eventId: "evt_1",
      confirmation: "sí",
    }).success).toBe(false);
    expect(operationSchema.safeParse({
      action: "cancel_queued_job",
      organizationId: "org_1",
      queue: "turno_ia",
      jobId: "turn_1",
      confirmation: "CANCELAR",
    }).success).toBe(true);
    expect(operationSchema.safeParse({
      action: "cancel_queued_job",
      organizationId: "org_1",
      queue: "turno_ia",
      jobId: "turn_1",
      confirmation: "CANCELAR",
      command: "arbitrary",
    }).success).toBe(false);
  });

  it("no inventa una operación de reindexado que el servidor no soporta", () => {
    expect(operationSchema.safeParse({
      action: "reindex",
      organizationId: "org_1",
    }).success).toBe(false);
  });

  it("protege la superficie cross-tenant y reprocesa solo un webhook fallido del negocio objetivo", () => {
    const route = read("src", "app", "api", "admin", "operations", "route.ts");
    expect(route).toContain("export const GET = withOwner");
    expect(route).toContain("export const POST = withOwner");
    expect(route).toContain("isInstanceOwner(session.userId)");
    expect(route).toContain("eq(schema.inboundWebhookEvent.organizationId, organization.id)");
    expect(route).toContain('eq(schema.inboundWebhookEvent.status, "failed")');
    expect(route).toContain('action: "inbound_webhook.reprocess_failed"');
    expect(route).toContain('action: "queue.job.cancel"');
  });
});

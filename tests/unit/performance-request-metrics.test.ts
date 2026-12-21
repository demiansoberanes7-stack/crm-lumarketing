import { describe, expect, it } from "vitest";
import { getRequestPerformanceSnapshot, recordApiRequest } from "@/server/performance/request-metrics";

describe("métricas acotadas de solicitudes", () => {
  it("agrega latencia por ruta y usa huellas en vez de IDs de usuario/tenant", () => {
    recordApiRequest({
      operation: "GET /api/contacts/contact_private_1234567890",
      durationMs: 140,
      status: 200,
      organizationId: "org_private_1234567890",
      userId: "user_private_1234567890",
    });
    recordApiRequest({
      operation: "GET /api/contacts/contact_private_abcdef1234",
      durationMs: 640,
      status: 500,
      organizationId: "org_private_1234567890",
      userId: "user_private_1234567890",
    });

    const snapshot = getRequestPerformanceSnapshot(60_000);
    const route = snapshot.routes.find((row) => row.route === "GET /api/contacts/:id");
    expect(route).toMatchObject({ requests: 2, errors: 1, p50Ms: 140, p95Ms: 640 });
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("org_private_1234567890");
    expect(serialized).not.toContain("user_private_1234567890");
    expect(snapshot.process.rssBytes).toBeGreaterThan(0);
  });
});

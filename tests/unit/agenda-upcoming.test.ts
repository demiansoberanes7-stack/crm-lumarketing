import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), "utf8");

describe("próximas citas del calendario", () => {
  it("consulta citas activas desde ahora y las limita en orden ascendente", () => {
    const route = read("src", "app", "api", "bookings", "route.ts");
    const query = read("src", "server", "agenda", "queries.ts");
    expect(route).toContain('url.searchParams.get("upcoming") === "1"');
    expect(route).toContain("scheduledAfterUtc: upcoming ? now : undefined");
    expect(route).toContain("limit: upcoming ? 12 : undefined");
    expect(query).toContain('eq(schema.booking.kind, "session")');
    expect(query).toContain('eq(schema.booking.status, "agendada")');
    expect(query).toContain("opts?.ascending ? asc(schema.booking.scheduledAt)");
  });

  it("muestra la lista de citas en el panel lateral derecho del calendario", () => {
    const client = read("src", "components", "bookings", "bookings-client.tsx");
    expect(client).toContain('fetch("/api/bookings?upcoming=1")');
    expect(client).toContain("Próximas citas");
    expect(client).toContain("Ordenadas de la más cercana a la más lejana");
  });
});

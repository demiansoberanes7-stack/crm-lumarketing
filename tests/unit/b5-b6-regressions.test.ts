import { readFileSync } from "node:fs";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PERMISSION_ROUTE_EXCEPTIONS,
  PERMISSION_MATRIX,
  hasPermission,
  type Permission,
} from "@/lib/auth/permissions";

const root = fileURLToPath(new URL("../../src/app/api/", import.meta.url)).replace(/\/$/, "");
const sensitiveAreas = [
  "expedientes",
  "contratos",
  "finances",
  "expenses",
  "charges",
  "contacts",
  "broadcasts",
  "catalog",
  "quotes",
  "settings",
];

describe("B5: permisos por rol", () => {
  it("expone una matriz owner/admin/member y limita member por asignacion", () => {
    expect(PERMISSION_MATRIX.owner).toBeDefined();
    expect(PERMISSION_MATRIX.admin).toBeDefined();
    expect(PERMISSION_MATRIX.member).toBeDefined();
    expect(hasPermission("member", "expedientes:read", { assigned: false })).toBe(false);
    expect(hasPermission("member", "expedientes:read", { assigned: true })).toBe(true);
    expect(hasPermission("admin", "finances:read", { assigned: false })).toBe(true);
  });

  it("no permite rutas sensibles autenticadas sin declaracion de permiso", () => {
  const routeFiles = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return routeFiles(path);
    return entry.name === "route.ts" ? [path] : [];
  });
  const uncovered = routeFiles(root)
      .filter((file) => sensitiveAreas.some((area) => file.includes(`/api/${area}/`)))
      .filter((file) => {
        const source = readFileSync(file, "utf8");
        const route = file.slice(root.length + 1).replace(/\/route\.ts$/, "");
        return source.includes("withAuth(") &&
          !source.includes("withPermission(") &&
          !PERMISSION_ROUTE_EXCEPTIONS.has(route);
      });
    expect(uncovered, `Rutas sin withPermission: ${uncovered.join(", ")}`).toEqual([]);
  });
});

describe("B6: turnos IA durables", () => {
  it("declara recuperación periódica y una clave idempotente por conversación/mensaje", () => {
    const source = readFileSync(new URL("../../src/server/ai/queue.ts", import.meta.url), "utf8");
    expect(source).toContain("recoverPendingAgentTurns");
    expect(source).toContain("startAgentTurnWorker");
    expect(source).toContain("agentTurn");
    expect(source).toContain("sourceMessageId");
    expect(source).toContain("onConflictDoNothing");
  });

  it("ejecuta un ciclo de respaldo si el worker no está listo", () => {
    const source = readFileSync(new URL("../../src/server/ai/trigger.ts", import.meta.url), "utf8");
    expect(source).toContain("agentTurnWorkerReady");
    expect(source).toContain("runAgentTurnWorkerOnce");
  });
});

void (null as unknown as Permission);

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { activityDetailForQuote, activityDetailForStage, activityTitleForQuote } from "@/server/dashboard/ops";

describe("actividad reciente del dashboard", () => {
  it("identifica al cliente y número de la cotización", () => {
    expect(activityTitleForQuote("created")).toBe("Cotización creada");
    expect(activityDetailForQuote("COT-104", "María López")).toBe("Cotización COT-104 · Para: María López");
  });

  it("identifica el prospecto y etapa anterior al mover una oportunidad", () => {
    expect(activityDetailForStage("Nuevo", "Juan Pérez")).toBe("De: Nuevo · Prospecto: Juan Pérez");
  });

  it("conserva detalles útiles cuando falta un contacto vinculado", () => {
    expect(activityDetailForQuote(null, null)).toBe("Cliente sin contacto vinculado");
    expect(activityDetailForStage(null, null)).toBe("Prospecto sin nombre");
  });
});

describe("presentación de citas en Inicio", () => {
  it("usa colores explícitos por estado y muestra citas/actividad antes del agente IA", () => {
    const source = readFileSync(new URL("../../src/components/dashboard/ops-overview.tsx", import.meta.url), "utf8");
    expect(source).toContain('agendada: "bg-blue-100 text-blue-800');
    expect(source).toContain('realizada: "bg-green-100 text-green-800');
    expect(source).toContain('no_show: "bg-red-100 text-red-800');
    expect(source).toContain('cancelada: "bg-red-100 text-red-800');
    expect(source.indexOf('title="Historial de citas"')).toBeLessThan(source.indexOf('title="Actividad reciente"'));
    expect(source.indexOf('title="Actividad reciente"')).toBeLessThan(source.indexOf('title="Agente de IA"'));
  });

  it("separa la caché por asesor y filtra citas, proyectos y tareas por responsable", () => {
    const ops = readFileSync(new URL("../../src/server/dashboard/ops.ts", import.meta.url), "utf8");
    const dashboard = readFileSync(new URL("../../src/server/dashboard/query.ts", import.meta.url), "utf8");
    expect(ops).toContain('`user:${access.userId}`');
    expect(ops).toContain("eq(schema.booking.userId, access.userId)");
    expect(ops).toContain("eq(schema.projectTask.assigneeId, access.userId)");
    expect(dashboard).toContain("assigned_user_id = ${access.userId}");
    expect(dashboard).toContain("assignee_id = ${access.userId}");
  });
});

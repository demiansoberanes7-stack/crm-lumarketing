import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OTHER_STAGES, bucketLabel, buildStageStream, stageColors } from "@/components/dashboard/series";

const order = ["Nuevo", "En conversación", "Interesado", "Cierre"];
const row = (bucket: string, stage: string, count: number) => ({ bucket, stage, count });

describe("montaña de etapas del pipeline", () => {
  it("rellena con cero las etapas sin leads ese día y respeta el orden del embudo", () => {
    const { data, series } = buildStageStream([row("2026-12-15", "Interesado", 2), row("2026-12-14", "Nuevo", 3)], order, "day");
    expect(series.map((item) => item.key)).toEqual(["Nuevo", "Interesado"]);
    expect(data).toEqual([
      { fecha: "14 dic", Nuevo: 3, Interesado: 0 },
      { fecha: "15 dic", Nuevo: 0, Interesado: 2 },
    ]);
  });

  it("cada etapa conserva su color aunque el filtro quite a otras", () => {
    const all = buildStageStream(order.map((stage) => row("2026-12-14", stage, 1)), order, "day");
    const one = buildStageStream([row("2026-12-14", "Interesado", 1)], order, "day");
    expect(one.series[0]!.color).toBe(all.series[2]!.color);
    expect(one.series[0]!.color).toBe(stageColors(order).get("Interesado"));
  });

  it("nunca repite color: con más de ocho etapas junta las menores sin perder leads", () => {
    const many = Array.from({ length: 11 }, (_, i) => `Etapa ${i}`);
    const { data, series } = buildStageStream(many.map((stage, i) => row("2026-12-14", stage, i + 1)), many, "day");
    expect(series).toHaveLength(8);
    expect(series.at(-1)!.key).toBe(OTHER_STAGES);
    expect(new Set(series.map((item) => item.color)).size).toBe(8);
    expect(series.reduce((sum, item) => sum + Number(data[0]![item.key]), 0)).toBe(66);
  });

  it("escribe las fechas como se leen", () => {
    expect(bucketLabel("2026-12-01", "month")).toBe("dic 26");
    expect(bucketLabel("2026-12-07", "week")).toBe("7 dic");
  });
});

it("las gráficas no dependen de degradados que Recharts descarta", () => {
  const charts = readFileSync(new URL("../../src/components/dashboard/charts.tsx", import.meta.url), "utf8");
  expect(charts).not.toMatch(/(fill|stroke|filter)=\{`url\(/);
});

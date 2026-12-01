/** Paleta compartida: las series de todas las gráficas usan estos mismos colores. */
export const CHART_SERIES = [
  { name: "Principal", color: "var(--chart-1)", end: "var(--chart-1-end)" },
  { name: "Éxito", color: "var(--chart-2)", end: "var(--chart-2-end)" },
  { name: "Atención", color: "var(--chart-3)", end: "var(--chart-3-end)" },
  { name: "Secundario", color: "var(--chart-4)", end: "var(--chart-4-end)" },
  { name: "Alterno", color: "var(--chart-5)", end: "var(--chart-5-end)" },
  { name: "Extra", color: "var(--chart-6)", end: "var(--chart-6-end)" },
] as const;

export function chartColor(index: number): string {
  return CHART_SERIES[index % CHART_SERIES.length]!.color;
}

export function chartColorEnd(index: number): string {
  return CHART_SERIES[index % CHART_SERIES.length]!.end;
}

/** Énfasis semántico para cifras importantes, igual en tarjetas y gráficas. */
export const INSIGHT_TONES = {
  positive: {
    text: "text-success-text",
    chip: "border-success-soft bg-success-tint text-success-text",
    dot: "var(--chart-2)",
  },
  attention: {
    text: "text-warning-text",
    chip: "border-warning-soft bg-warning-tint text-warning-text",
    dot: "var(--chart-3)",
  },
  critical: {
    text: "text-danger-text",
    chip: "border-danger-soft bg-danger-tint text-danger-text",
    dot: "var(--danger)",
  },
  neutral: {
    text: "text-text-2",
    chip: "border-border bg-subtle text-text-2",
    dot: "var(--chart-4)",
  },
} as const;

export type InsightTone = keyof typeof INSIGHT_TONES;

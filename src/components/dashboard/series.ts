/** Preparación de las series del Dashboard, sin React, para poder probarla. */

export type Bucket = "day" | "week" | "month";

const MAX_COLORS = 8;
export const OTHER_STAGES = "Otras etapas";

/** «2026-12-14» → «14 dic»; por mes, «dic 26». */
export function bucketLabel(iso: string, bucket: Bucket = "day"): string {
  const date = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  const month = new Intl.DateTimeFormat("es-MX", { month: "short", timeZone: "UTC" }).format(date).replace(".", "");
  return bucket === "month" ? `${month} ${iso.slice(2, 4)}` : `${date.getUTCDate()} ${month}`;
}

/**
 * Color de cada etapa según su lugar en el embudo, no según cuántos leads
 * tenga: al filtrar por asesor o cambiar de período conserva el suyo.
 */
export function stageColors(names: string[]): Map<string, string> {
  return new Map([...new Set(names)].map((name, index) => [name, `var(--series-${(index % MAX_COLORS) + 1})`]));
}

export function buildStageStream(
  rows: { bucket: string; stage: string; count: number }[],
  stageOrder: string[],
  bucket: Bucket
) {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.stage, (totals.get(row.stage) ?? 0) + row.count);
  const present = [...new Set([...stageOrder, ...[...totals.keys()].sort()])].filter((stage) => totals.has(stage));

  // Más de ocho etapas con datos: las menos pobladas se juntan, sin repetir color.
  const grouped = present.length > MAX_COLORS;
  const keep = new Set(
    grouped
      ? [...present].sort((a, b) => totals.get(b)! - totals.get(a)!).slice(0, MAX_COLORS - 1)
      : present
  );
  const stages = present.filter((stage) => keep.has(stage));
  if (grouped) stages.push(OTHER_STAGES);

  const preferred = stageColors(stageOrder);
  const used = new Set<string>();
  const colors = new Map<string, string>();
  for (const stage of stages) {
    let color = stage === OTHER_STAGES ? "var(--text-3)" : preferred.get(stage);
    if (!color || used.has(color)) {
      color = Array.from({ length: MAX_COLORS }, (_, i) => `var(--series-${i + 1})`).find((c) => !used.has(c)) ?? "var(--text-3)";
    }
    used.add(color);
    colors.set(stage, color);
  }

  const byBucket = new Map<string, Record<string, string | number>>();
  for (const row of [...rows].sort((a, b) => a.bucket.localeCompare(b.bucket))) {
    let point = byBucket.get(row.bucket);
    if (!point) {
      point = { fecha: bucketLabel(row.bucket, bucket), ...Object.fromEntries(stages.map((stage) => [stage, 0])) };
      byBucket.set(row.bucket, point);
    }
    const key = keep.has(row.stage) ? row.stage : OTHER_STAGES;
    point[key] = Number(point[key] ?? 0) + row.count;
  }
  return {
    data: [...byBucket.values()],
    series: stages.map((stage) => ({ key: stage, color: colors.get(stage)! })),
  };
}

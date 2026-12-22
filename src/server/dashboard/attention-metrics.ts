export type StageDurationSummary = {
  avg_days: number;
  records: number;
  approximate_records: number;
};

export function percentageOrNull(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function weightedStageAverage(rows: StageDurationSummary[]): number | null {
  const records = rows.reduce((total, row) => total + row.records, 0);
  return records > 0 ? rows.reduce((total, row) => total + row.avg_days * row.records, 0) / records : null;
}

export function approximateStageRecords(rows: StageDurationSummary[]): number {
  return rows.reduce((total, row) => total + row.approximate_records, 0);
}

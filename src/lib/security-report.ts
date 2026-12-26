export type Severity = "critica" | "alta" | "media" | "baja";
export const SEVERITIES: Severity[] = ["critica", "alta", "media", "baja"];
export const SEVERITY_LABEL: Record<Severity, string> = { critica: "Crítica", alta: "Alta", media: "Media", baja: "Baja" };

/** Una librería de producción con un fallo publicado. */
export type SecurityFinding = {
  id: string;
  package: string;
  version: string;
  severity: Severity;
  summary: string;
  /** Primera versión corregida, si ya existe. */
  fixedIn: string | null;
  url: string;
  firstSeen: string;
  /** Cuándo dejó de aparecer; `null` = sigue abierta. */
  resolvedAt: string | null;
};
export type SecurityScan = { at: string; packages: number; open: number; added: number; resolved: number };
export type SecurityState = { scans: SecurityScan[]; findings: SecurityFinding[] };
/** Un ajuste de la instalación que conviene tener bien. */
export type SecurityCheck = { key: string; ok: boolean; title: string; detail: string; steps: string[] };
export type SecurityOverview = SecurityState & { checks: SecurityCheck[] };

export function solutionFor(finding: SecurityFinding): string {
  return finding.fixedIn
    ? `Actualizar ${finding.package} de ${finding.version} a ${finding.fixedIn} o posterior, probar y publicar.`
    : `Aún no hay versión corregida de ${finding.package}. Revisar si el CRM usa la parte afectada y vigilar la publicación.`;
}

/** Junta lo encontrado ahora con el historial: conserva fechas y marca lo resuelto. */
export function mergeScan(
  previous: SecurityState,
  found: Omit<SecurityFinding, "firstSeen" | "resolvedAt">[],
  packages: number,
  at: string
): SecurityState {
  const key = (item: { id: string; package: string }) => `${item.id} ${item.package}`;
  const now = new Map(found.map((item) => [key(item), item]));
  let added = 0;
  let resolved = 0;
  const findings: SecurityFinding[] = previous.findings.map((old) => {
    const current = now.get(key(old));
    now.delete(key(old));
    if (current) {
      if (old.resolvedAt) added += 1;
      return { ...old, ...current, resolvedAt: null };
    }
    if (old.resolvedAt) return old;
    resolved += 1;
    return { ...old, resolvedAt: at };
  });
  for (const item of now.values()) { added += 1; findings.push({ ...item, firstSeen: at, resolvedAt: null }); }
  const rank = (item: SecurityFinding) => (item.resolvedAt ? 10 : 0) + SEVERITIES.indexOf(item.severity);
  findings.sort((a, b) => rank(a) - rank(b) || (b.resolvedAt ?? "").localeCompare(a.resolvedAt ?? "") || a.package.localeCompare(b.package));
  const open = findings.filter((item) => !item.resolvedAt).length;
  return { scans: [{ at, packages, open, added, resolved }, ...previous.scans].slice(0, 50), findings: findings.slice(0, 500) };
}

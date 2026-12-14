export type DiagnosticSeverity = "error" | "warning" | "info" | string;

export function diagnosticOutcome(severity: DiagnosticSeverity): { label: string; className: string } {
  if (severity === "info") return { label: "Información", className: "text-text-2" };
  if (severity === "warning") return { label: "Advertencia", className: "text-warning-text" };
  return { label: "Error", className: "text-danger-text" };
}

export function diagnosticCodeLine(code: string, source: string, metadata: Record<string, unknown>): string {
  const parts = [`Código del evento: ${code}`, `origen: ${source}`];
  if (typeof metadata.correlationId === "string" && metadata.correlationId) {
    parts.push(`correlación: ${metadata.correlationId}`);
  }
  if (typeof metadata.provider === "string" && metadata.provider.trim()) {
    parts.push(`proveedor: ${metadata.provider}`);
  }
  if (typeof metadata.errorCode === "string" && metadata.errorCode !== "unknown") {
    parts.push(`código técnico: ${metadata.errorCode}`);
  }
  return parts.join(" · ");
}

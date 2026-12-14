import { describe, expect, it } from "vitest";
import { diagnosticCodeLine, diagnosticOutcome } from "@/lib/diagnostics-display";
import { currentDiagnosticCorrelationId, withDiagnosticCorrelation } from "@/server/diagnostics/context";

describe("presentación de diagnósticos", () => {
  it("no presenta los eventos informativos como errores", () => {
    expect(diagnosticOutcome("info")).toEqual({ label: "Información", className: "text-text-2" });
    expect(diagnosticOutcome("warning").label).toBe("Advertencia");
    expect(diagnosticOutcome("error").label).toBe("Error");
  });

  it("separa código de evento, proveedor y código técnico, y omite unknown", () => {
    expect(diagnosticCodeLine("api_failed", "api", { correlationId: "trace-1", provider: "meta", errorCode: "ETIMEDOUT" }))
      .toBe("Código del evento: api_failed · origen: api · correlación: trace-1 · proveedor: meta · código técnico: ETIMEDOUT");
    expect(diagnosticCodeLine("webhook_received", "meta", { errorCode: "unknown" }))
      .toBe("Código del evento: webhook_received · origen: meta");
  });

  it("propaga el mismo identificador por el contexto asíncrono del request", async () => {
    await withDiagnosticCorrelation(async (correlationId) => {
      expect(correlationId).toBe("trace-test");
      await Promise.resolve();
      expect(currentDiagnosticCorrelationId()).toBe("trace-test");
    }, "trace-test");
    expect(currentDiagnosticCorrelationId()).toBeUndefined();
  });
});

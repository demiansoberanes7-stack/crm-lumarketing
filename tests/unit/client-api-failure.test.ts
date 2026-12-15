import { describe, expect, it } from "vitest";
import { clientApiFailure } from "@/lib/client-api-failure";

describe("diagnóstico de lecturas fallidas", () => {
  it("incluye endpoint, status, código y correlación sin mostrar la consulta interna", async () => {
    const response = new Response(JSON.stringify({
      error: { code: "internal", message: "Error interno" },
    }), {
      status: 500,
      headers: { "content-type": "application/json", "x-correlation-id": "corr_read_123" },
    });
    const detail = await clientApiFailure(response, "/api/catalog");
    expect(detail).toContain("/api/catalog");
    expect(detail).toContain("HTTP 500");
    expect(detail).toContain("internal");
    expect(detail).toContain("corr_read_123");
    expect(detail).not.toContain("SELECT");
  });

  it("distingue los errores de red de una respuesta HTTP", async () => {
    await expect(clientApiFailure(null, "/api/conversations")).resolves.toContain("sin respuesta del servidor");
  });
});

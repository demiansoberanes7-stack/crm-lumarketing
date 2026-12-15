/** Safe client detail for failed list reads; server diagnostics keep the cause. */
export async function clientApiFailure(response: Response | null, endpoint: string): Promise<string> {
  if (!response) return `${endpoint}: sin respuesta del servidor (error de red o conexión).`;
  const data = await response.clone().json().catch(() => null) as {
    error?: { code?: string; message?: string };
  } | null;
  const code = data?.error?.code ? ` · ${data.error.code}` : "";
  const message = data?.error?.message ? `: ${data.error.message}` : "";
  const correlationId = response.headers.get("x-correlation-id");
  const reference = correlationId ? ` · ID de diagnóstico ${correlationId}` : "";
  return `${endpoint}: HTTP ${response.status}${code}${message}${reference}.`;
}

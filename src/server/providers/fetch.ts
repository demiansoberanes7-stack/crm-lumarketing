import type { ProviderId } from "@/lib/providers/catalog";
import { currentActorUserId } from "@/server/diagnostics/context";
import { mayRead, noteOutcome, outcomeOf, outcomeOfError } from "./health";

const DEFAULT_TIMEOUT_MS = 30_000;

/** El servicio lleva varias fallas seguidas: no se le insiste durante unos segundos. */
export class ProviderUnavailableError extends Error {
  readonly provider: ProviderId;
  constructor(provider: ProviderId) {
    super("El servicio externo no está respondiendo; se volverá a intentar en unos segundos");
    this.name = "ProviderUnavailableError";
    this.provider = provider;
  }
}

/**
 * Única puerta HTTP hacia un proveedor. Se comporta como `fetch` (misma
 * respuesta, mismos errores) y además pone tiempo límite, mide y corta.
 *
 * El corte solo detiene LECTURAS que nadie está esperando: las de tareas de fondo.
 * A quien toca un botón no se le contesta con la falla de otro negocio. Un envío
 * (POST, PUT, DELETE) siempre se intenta: suponer que va a fallar perdería un
 * mensaje de verdad. Tampoco se reintenta aquí: repetir es decisión de quien sabe
 * si la operación es idempotente.
 */
export async function providerFetch(
  provider: ProviderId,
  url: string | URL,
  init: RequestInit = {},
  /** `probe`: se intenta aunque haya corte, también fuera de la petición de una persona. */
  options: { probe?: boolean } = {}
): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  if (!options.probe && !currentActorUserId() && (method === "GET" || method === "HEAD") && !mayRead(provider)) {
    throw new ProviderUnavailableError(provider);
  }
  const startedAt = performance.now();
  try {
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS) });
    noteOutcome(provider, outcomeOf(response.status), performance.now() - startedAt);
    return response;
  } catch (error) {
    noteOutcome(provider, outcomeOfError(error), performance.now() - startedAt);
    throw error;
  }
}

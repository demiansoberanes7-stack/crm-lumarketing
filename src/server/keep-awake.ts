/**
 * Mantener despierto el proceso en hostings que lo duermen sin visitas (los
 * workers viven dentro: dormido no avanzan automatizaciones, campañas ni correo).
 *
 * Se visita a sí mismo por su URL pública, que es lo que el hosting cuenta como
 * actividad. Apagado por defecto (`KEEP_AWAKE=on`): consume el plan de quien
 * paga el servidor y esa decisión es suya.
 */
const EVERY_MS = 3 * 60_000;

export function keepAwakeUrl(env: { KEEP_AWAKE?: string; APP_BASE_URL?: string }): string | null {
  if (env.KEEP_AWAKE !== "on" || !env.APP_BASE_URL?.startsWith("https://")) return null;
  return new URL("/api/health", env.APP_BASE_URL).toString();
}

export async function startKeepAwake(): Promise<void> {
  const url = keepAwakeUrl({ KEEP_AWAKE: process.env.KEEP_AWAKE, APP_BASE_URL: process.env.APP_BASE_URL });
  if (!url) return;
  setInterval(() => {
    fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch((error) => {
      console.warn("[keep-awake] la visita propia falló:", error instanceof Error ? error.message : error);
    });
  }, EVERY_MS).unref();
}

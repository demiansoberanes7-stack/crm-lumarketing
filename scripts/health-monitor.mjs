/**
 * Vigilante externo: pregunta a `/api/health` y sale con error si el CRM no
 * responde, se quedó sin base o alguna tarea interna se detuvo.
 *
 * Corre fuera del servidor (`.github/workflows/vigilante.yml`): un proceso
 * caído no puede avisar que se cayó.
 *
 * Uso: HEALTH_URL=https://tu-crm.com/api/health node scripts/health-monitor.mjs
 */
const url = process.env.HEALTH_URL;
if (!url) {
  console.error("Falta HEALTH_URL");
  process.exit(1);
}
const ATTEMPTS = 3;
const WAIT_MS = Number(process.env.HEALTH_RETRY_MS ?? 30_000);

/** Devuelve el problema en palabras, o null si todo está bien. */
async function problem() {
  let res;
  try {
    res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    return `el CRM no responde (${error instanceof Error ? error.message : error})`;
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.ok !== true) {
    return body?.error?.code === "db_unavailable"
      ? "el CRM responde, pero sin base de datos"
      : `el CRM respondió ${res.status}`;
  }
  // Una versión anterior a este aviso no manda `workers`: no es un fallo.
  if (body.workers && !body.workers.ok) return `tareas detenidas: ${body.workers.stopped.join(", ")}`;
  // La versión solo se enseña con la sesión del propietario; aquí no la hay.
  console.log("OK  el CRM responde y sus tareas internas están vivas");
  return null;
}

// Un reinicio por publicación dura segundos: se insiste antes de avisar.
let found = null;
for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
  found = await problem();
  if (!found) process.exit(0);
  console.log(`intento ${attempt}/${ATTEMPTS}: ${found}`);
  if (attempt < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
}
// `::error` lo muestra GitHub como título del fallo, también en el correo.
console.error(`${process.env.GITHUB_ACTIONS ? "::error title=CRM con problemas::" : ""}${found}`);
process.exit(1);

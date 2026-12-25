/**
 * Copia en el dispositivo (docs/copia-en-el-dispositivo.md). Encendida por
 * defecto; `DEVICE_CACHE=off` la retira de todos los navegadores en su siguiente
 * visita. En desarrollo no aplica: los archivos cambian sin cambiar de nombre.
 */
export function deviceCacheEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "production" && env.DEVICE_CACHE?.trim().toLowerCase() !== "off";
}

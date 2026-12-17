import {
  LAYER_IMPORT_RULES,
  SHARED_MODULE_ID,
  type ImportDecision,
  type ImportRequest,
  type ModuleGraphValidation,
  type ModuleManifest,
} from "./contracts";

const MODULE_ID = /^[a-z][a-z0-9-]*$/;

/** Declara un módulo con IDs normalizados e inmutables. */
export function defineModule(manifest: ModuleManifest): ModuleManifest {
  if (!MODULE_ID.test(manifest.id)) {
    throw new Error(`Id de módulo inválido: "${manifest.id}" (usa minúsculas y guiones)`);
  }
  const dependsOn = [...new Set(manifest.dependsOn ?? [])];
  if (dependsOn.includes(manifest.id)) {
    throw new Error(`El módulo "${manifest.id}" no puede depender de sí mismo`);
  }
  const owns = [...new Set(manifest.owns ?? [])];
  return Object.freeze({
    id: manifest.id,
    dependsOn: Object.freeze(dependsOn),
    owns: Object.freeze(owns),
  });
}

/**
 * Valida IDs, duplicados, dependencias desconocidas y ciclos.
 * No crea módulos: solo autoriza un grafo que luego puede usarse en tests.
 */
export function validateModuleGraph(
  modules: readonly ModuleManifest[]
): ModuleGraphValidation {
  const errors: string[] = [];
  const graph: Record<string, ModuleManifest> = {};

  for (const manifest of modules) {
    if (!MODULE_ID.test(manifest.id)) {
      errors.push(`Id inválido: "${manifest.id}"`);
      continue;
    }
    if (graph[manifest.id]) {
      errors.push(`Módulo duplicado: "${manifest.id}"`);
      continue;
    }
    if (manifest.dependsOn?.includes(manifest.id)) {
      errors.push(`"${manifest.id}" depende de sí mismo`);
    }
    graph[manifest.id] = manifest;
  }

  for (const manifest of Object.values(graph)) {
    for (const dependency of manifest.dependsOn ?? []) {
      if (!graph[dependency]) {
        errors.push(`"${manifest.id}" depende de "${dependency}", que no existe`);
      }
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cycle = (id: string, path: string[]): string | null => {
    if (visiting.has(id)) return [...path, id].join(" → ");
    if (visited.has(id)) return null;
    visiting.add(id);
    for (const dependency of graph[id]?.dependsOn ?? []) {
      if (!graph[dependency]) continue;
      const found = cycle(dependency, [...path, id]);
      if (found) return found;
    }
    visiting.delete(id);
    visited.add(id);
    return null;
  };
  for (const id of Object.keys(graph)) {
    const found = cycle(id, []);
    if (found) {
      errors.push(`Dependencia circular: ${found}`);
      break;
    }
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, graph: Object.freeze(graph) };
}

/**
 * Decide si un import entre capas/módulos respeta las reglas.
 * - Dentro del módulo: solo las capas de `LAYER_IMPORT_RULES`.
 * - Entre módulos: únicamente el `public` del módulo destino y con
 *   dependencia declarada; `domain` nunca importa otro módulo.
 * - `shared` es el kernel y se importa por su `public`.
 */
export function canImport(request: ImportRequest): ImportDecision {
  const { graph, fromModule, fromLayer, toModule, toLayer } = request;
  if (!graph[fromModule]) {
    return { allowed: false, reason: `Módulo origen desconocido: "${fromModule}"` };
  }

  if (fromModule === toModule) {
    const layers = LAYER_IMPORT_RULES[fromLayer];
    return layers.includes(toLayer)
      ? { allowed: true }
      : {
          allowed: false,
          reason: `La capa "${fromLayer}" no puede importar "${toLayer}" del mismo módulo`,
        };
  }

  if (toModule === SHARED_MODULE_ID) {
    return toLayer === "public"
      ? { allowed: true }
      : { allowed: false, reason: "El shared kernel solo se importa por su public" };
  }

  if (toLayer !== "public") {
    return {
      allowed: false,
      reason: `Import profundo: otro módulo solo se importa por "${toModule}/public"`,
    };
  }
  if (fromLayer === "domain") {
    return { allowed: false, reason: "domain no puede depender de otro módulo" };
  }
  const dependsOn = graph[fromModule]?.dependsOn ?? [];
  return dependsOn.includes(toModule)
    ? { allowed: true }
    : {
        allowed: false,
        reason: `"${fromModule}" no declara dependencia de "${toModule}"`,
      };
}

/** Ruta canónica del punto de entrada público de un módulo. */
export function publicEntrypoint(id: string): string {
  return `src/modules/${id}/public.ts`;
}

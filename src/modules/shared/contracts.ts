/**
 * Contratos base de la arquitectura modular.
 *
 * Un módulo se declara con `defineModule` y solo se crea cuando tiene
 * comportamiento propio, datos que posee y una API pública. Las capas de un
 * módulo siguen la dirección domain ← application ← infrastructure/presentation;
 * otro módulo solo puede importar su `public`.
 */

export type ModuleId = string;

export type ModuleLayer =
  | "domain"
  | "application"
  | "infrastructure"
  | "presentation"
  | "public";

export type ModuleManifest = {
  readonly id: ModuleId;
  /** Módulos de los que depende; sus imports permitidos pasan por `public`. */
  readonly dependsOn?: readonly ModuleId[];
  /** Recursos/tablas que el módulo posee y nadie más escribe. */
  readonly owns?: readonly string[];
};

/** Shared kernel: auth, tenant, errores, eventos y contratos puros. */
export const SHARED_MODULE_ID = "shared";

/** Qué capas puede importar cada capa DENTRO del mismo módulo. */
export const LAYER_IMPORT_RULES: Readonly<
  Record<ModuleLayer, readonly ModuleLayer[]>
> = Object.freeze({
  domain: Object.freeze(["domain"] as const),
  application: Object.freeze(["domain", "application"] as const),
  infrastructure: Object.freeze(["domain", "application", "infrastructure"] as const),
  presentation: Object.freeze(["application", "domain", "presentation"] as const),
  public: Object.freeze(["application", "domain", "public"] as const),
});

export type ModuleGraph = Readonly<Record<ModuleId, ModuleManifest>>;

export type ModuleGraphValidation =
  | { readonly ok: true; readonly graph: ModuleGraph }
  | { readonly ok: false; readonly errors: readonly string[] };

export type ImportRequest = {
  readonly graph: ModuleGraph;
  readonly fromModule: ModuleId;
  readonly fromLayer: ModuleLayer;
  readonly toModule: ModuleId;
  readonly toLayer: ModuleLayer;
};

export type ImportDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: string };

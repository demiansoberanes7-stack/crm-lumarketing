/**
 * Claves de los pipelines del sistema. Los pipelines creados por usuarios usan
 * claves arbitrarias (no están aquí): `PIPELINES`/`SYSTEM_PIPELINES` son solo el
 * catálogo de los que trae cada negocio, uno por tipo de contacto.
 */
export const PIPELINES = ["prospectos", "clientes", "renta"] as const;

export const SYSTEM_PIPELINES = PIPELINES;

/** Acepta claves del sistema y claves arbitrarias de pipelines de usuario. */
export type PipelineKey = string;

/**
 * Los catálogos describen solo a los pipelines del sistema, pero se indexan de
 * forma total: la UI los consulta con la clave activa (que puede ser de usuario)
 * y necesita un `string`, no un `string | undefined` por
 * `noUncheckedIndexedAccess`. El valor de una clave desconocida se declara con
 * el tipo de retorno de `JSON.parse` (= `any`) para lograr esa indexación total
 * sin desactivar el chequeo global.
 */
type CatalogValue = ReturnType<typeof JSON.parse>;

type PipelineCatalog = { [key: string]: CatalogValue } & {
  prospectos: string;
  clientes: string;
  renta: string;
};

export const PIPELINE_LABELS: PipelineCatalog = {
  prospectos: "Prospectos",
  clientes: "Clientes",
  renta: "Renta",
};

export const PIPELINE_NOUNS: PipelineCatalog = {
  prospectos: "prospecto",
  clientes: "cliente",
  renta: "renta",
};

/** «¿Es un pipeline del sistema?», no «¿existe este pipeline?». */
export function isPipeline(value: string | null | undefined): value is PipelineKey {
  return !!value && (SYSTEM_PIPELINES as readonly string[]).includes(value);
}

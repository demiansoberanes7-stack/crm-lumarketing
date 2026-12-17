/**
 * Servicio de resolución de identidad de contactos.
 *
 * Funciones puras (sin dependencias de BD) para normalizar teléfonos, correos
 * e identificadores externos. Lógica de búsqueda y detección de duplicados que
 * opera dentro de una organización activa, respetando el aislamiento multiempresa.
 *
 * Principios:
 * - No fusiona automáticamente identidades ambiguas.
 * - Permite relacionar múltiples canales con un mismo contacto.
 * - Todos los resultados incluyen el `organizationId` para aislamiento.
 * - Los criterios de coincidencia son deterministas y configurables.
 */
import { normalizeContactPhone } from "./phone";
import type { ContactRecord } from "./contact-record";

/**
 * Tipos de canal y sus respectivos valores de normalización.
 *
 * Cada canal tiene un formato esperado y una función de normalización asociada.
 * Los correos se normalizan a minúsculas y trimmed. Los teléfonos ya tienen
 * su propia normalización en `normalizeContactPhone`.
 */
export const CHANNEL_NORMALIZERS = {
  whatsapp: {
    normalizeIdentity: normalizeContactPhone,
    label: "WhatsApp",
  },
  llamada: {
    normalizeIdentity: (v: string) => v.trim(),
    label: "Llamada",
  },
  correo: {
    normalizeIdentity: (v: string) => v.trim().toLowerCase(),
    label: "Correo",
  },
  presencial: {
    normalizeIdentity: (v: string) => v.trim(),
    label: "Presencial",
  },
  otro: {
    normalizeIdentity: (v: string) => v.trim(),
    label: "Otro",
  },
} as const;

/** Canal normalizer discriminante (solo valores reconocidos). */
export function isChannelValue(value: unknown): value is keyof typeof CHANNEL_NORMALIZERS {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(CHANNEL_NORMALIZERS, value);
}

/** Normaliza un identificador según el canal especificado. */
export function normalizeChannelIdentity(
  channel: keyof typeof CHANNEL_NORMALIZERS,
  identity: string
): string {
  const normalizer = CHANNEL_NORMALIZERS[channel].normalizeIdentity;
  return normalizer(identity);
}

/**
 * Datos extraídos de un contacto para comparación de identidad.
 *
 * Solo los campos relevantes para determinar si dos contactos podrían ser
 * la misma persona en el mismo organización. Se excluyen campos sensibles o
 * que no sirven para la coincidencia (e.g. notas, ficha, etc.).
 */
export type IdentitySearchFields = {
  channel: string;
  normalizedIdentity: string;
  name: string | null;
  email: string | null;
  /** Any other external identifier (e.g. customer ID from integrated system). */
  externalId: string | null;
};

/** Resultado de una búsqueda de coincidencia dentro de una organización. */
export type IdentityMatch = {
  contactId: string;
  name: string | null;
  channel: string;
  normalizedIdentity: string;
  email: string | null;
  /** Puntuación de coincidencia (0-100), más alta = más probable que sea el mismo contacto. */
  score: number;
  /** Motivos de la puntuación (para transparencia). */
  reasons: string[];
};

/**
 * Opciones para la búsqueda de identidad.
 *
 * Permite configurar qué campos considerar y umbrales de afinidad.
 */
export type IdentitySearchOptions = {
  /** Canal opcional para filtrar (si no se especifica, busca en todos). */
  channel?: string;
  /** Umbral mínimo de puntuación para incluir un resultado (0-100). */
  minScore?: number;
  /** Excluir un contacto por ID (útil al editar/ver un contacto existente). */
  excludeContactId?: string;
};

/**
 * Resultado de una búsqueda de identidad.
 *
 * Incluye los contactos coincidentes ordenados por puntuación, junto con
 * el conteo total y la organización buscada.
 */
export type IdentitySearchResult = {
  organizationId: string;
  query: IdentitySearchFields;
  matches: IdentityMatch[];
  total: number;
};

export type IdentitySearchCandidate = {
  contactId: string;
  name: string | null;
  channel: string;
  normalizedIdentity: string;
  email: string | null;
};

/**
 * Realiza una búsqueda de contactos potencialmente idénticos dentro de una
 * organización activa, utilizando los campos provistos.
 *
 * La búsqueda es determinista y considera:
 * - Igualdad exacta del canal + identidad normalizada
 * - Coincidencia de nombre (fuzzy suplementaria, no bloqueante)
 * - Coincidencia de correo electrónico (si está presente)
 *
 * Los resultados están ordenados por puntuación descendente. Las coincidencias
 * con puntuación 100 suelen ser duplicados verdaderos (misma identidad normalizada
 * y mismo canal). Las coincidencias con puntuación menor pueden ser candidatos
 * que requieren revisión manual.
 *
 * @param organizationId - ID de la organización activa (contexto multiempresa)
 * @param fields - Campos de identidad a buscar (canal, identidad normalizada, nombre, email)
 * @param options - Opciones de búsqueda (canal filtrar, umbral mínimo, excluir contacto)
 * @returns Resultado con coincidencias ordenadas y metadatos
 */
export function searchIdentities(
  organizationId: string,
  fields: IdentitySearchFields,
  options: IdentitySearchOptions = {},
  candidates: readonly IdentitySearchCandidate[] = []
): IdentitySearchResult {
  const { channel: filterChannel, minScore = 0, excludeContactId } = options;
  const matches = candidates
    .filter((candidate) => candidate.contactId !== excludeContactId)
    .filter((candidate) => !filterChannel || candidate.channel === filterChannel)
    .map((candidate) => {
      const { score, reasons } = calculateMatchScore(fields, {
        channel: candidate.channel,
        normalizedIdentity: candidate.normalizedIdentity,
        name: candidate.name,
        email: candidate.email,
        externalId: null,
      });
      return { ...candidate, score, reasons };
    });

  return {
    organizationId,
    query: fields,
    matches: filterAndSortMatches(matches, minScore),
    total: matches.length,
  };
}

/**
 * Calcula una puntuación de coincidencia entre dos conjuntos de campos de identidad.
 *
 * La puntuación considera:
 * - Igualdad exacta de canal + identidad normalizada: +50 puntos
 * - Igualdad exacta de nombre: +20 puntos
 * - Igualdad exacta de correo: +20 puntos
 * - Prefijo/sufijo parcial en teléfono: +10 puntos
 * - Ausencia de campos críticos: -10 puntos (descartar)
 *
 * El máximo es 100 puntos.
 *
 * @param a - Primeros campos de identidad
 * @param b - Segundos campos de identidad
 * @returns Puntuación de 0 a 100
 */
export function calculateMatchScore(
  a: IdentitySearchFields,
  b: IdentitySearchFields
): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  // Canal + identidad normalizada exacta (peso máximo)
  if (a.channel === b.channel && a.normalizedIdentity === b.normalizedIdentity) {
    score += 50;
    reasons.push("canal e identidad normalizada idénticos");
  }

  // Nombre exacto
  if (a.name && b.name && a.name === b.name) {
    score += 20;
    reasons.push("nombre idéntico");
  }

  // Correo electrónico exacto
  if (a.email && b.email && a.email === b.email) {
    score += 20;
    reasons.push("correo electrónico idéntico");
  }

  // Telefonía: coincidencia de prefijo (útil para números internacionales)
  if (
    a.normalizedIdentity &&
    b.normalizedIdentity &&
    a.normalizedIdentity.startsWith(b.normalizedIdentity.slice(0, 3)) &&
    a.normalizedIdentity !== b.normalizedIdentity
  ) {
    score += 10;
    reasons.push("prefijo de número coincidente");
  }

  // Descuento si faltan campos críticos
  if (!a.normalizedIdentity || !b.normalizedIdentity) {
    score -= 10;
    reasons.push("falta identidad normalizada crítica");
  }

  // Clamp to 0-100
  const finalScore = Math.max(0, Math.min(100, score));
  return { score: finalScore, reasons };
}

/**
 * Filtra y ordena coincidencias por umbral de afinidad.
 *
 * @param matches - Lista de coincidencias brutas de la BD
 * @param minScore - Puntuación mínima para incluir (por defecto 0)
 * @returns Filtradas y ordenadas descendentemente por puntuación
 */
export function filterAndSortMatches(
  matches: Array<{ contactId: string; name: string | null; channel: string; normalizedIdentity: string; email: string | null; score: number; reasons: string[] }>,
  minScore: number = 0
): Array<IdentityMatch> {
  const filtered = matches
    .filter((m) => m.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .map((m) => ({
      contactId: m.contactId,
      name: m.name,
      channel: m.channel,
      normalizedIdentity: m.normalizedIdentity,
      email: m.email,
      score: m.score,
      reasons: m.reasons,
    }));

  return filtered;
}

/**
 * Determina si dos contactos deben considerarse candidatos a fusión.
 *
 * Una fusión solo debe realizarse cuando:
 * 1. El usuario lo autorice explícitamente.
 * 2. La puntuación sea >= 80 (umbral alto).
 * 3. Los canales sean compatibles (mismos canal o canales relacionados).
 * 4. No haya datos contradictorios críticos.
 *
 * @param a - Primer contacto (record parcial)
 * @param b - Segundo contacto (record parcial)
 * @returns `true` si son candidatos a fusión, `false` en otro caso.
 */
export function shouldSuggestMerge(
  a: ContactRecord,
  b: ContactRecord
): {
  suggest: boolean;
  reason: string;
  minScore: number;
} {
  const { score, reasons } = calculateMatchScore(
    {
      channel: a.channel,
      normalizedIdentity: a.waIdentity,
      name: a.name,
      email: a.email,
      externalId: null,
    },
    {
      channel: b.channel,
      normalizedIdentity: b.waIdentity,
      name: b.name,
      email: b.email,
      externalId: null,
    }
  );

  const suggest = score >= 80 && reasons.length >= 2;

  return {
    suggest,
    reason: suggest ? "Coincidencia fuerte" : getPrimaryReason(reasons),
    minScore: score,
  };
}

/** Obtiene la razón principal de la puntuación (para mensajes al usuario). */
function getPrimaryReason(reasons: string[]): string {
  const primaryReason = reasons[0];
  if (!primaryReason) return "Sin datos suficientes para comparar";
  if (reasons.some((reason) => reason.includes("idéntico"))) return primaryReason;
  return primaryReason;
}

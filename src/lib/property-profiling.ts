import type { AgentFichaField } from "@/lib/agent-config";

/**
 * Qué hace falta saber de quien pregunta por una propiedad. Las claves son las
 * mismas que llena el formulario de la página pública (`lead-questions.ts`):
 * lo que se contesta en el chat también sirve en Segmentos y en el reparto.
 */
export const PROPERTY_FICHA_FIELDS: AgentFichaField[] = [
  { key: "operacion", label: "Comprar o Rentar" },
  { key: "tipo_inmueble", label: "Tipo de propiedad" },
  { key: "zona_interes", label: "Zona que busca" },
  { key: "presupuesto", label: "Presupuesto" },
  { key: "recamaras", label: "Recámaras" },
  { key: "forma_pago", label: "De contado, Con crédito o Aún no lo sé" },
  { key: "tipo_credito", label: "Infonavit, FOVISSSTE, Bancario u Otro" },
  { key: "plazo", label: "Para cuándo la necesita" },
  { key: "disponibilidad", label: "Cuándo puede verla o recibir llamada" },
  { key: "propiedad_interes", label: "Propiedad que le interesó" },
];

/** Lo que configuró el negocio y, si vende propiedades, además lo que hay que saber para venderlas. */
export function withPropertyFields(fields: AgentFichaField[], sellsProperties: boolean): AgentFichaField[] {
  if (!sellsProperties) return fields;
  return [...fields, ...PROPERTY_FICHA_FIELDS.filter((field) => !fields.some((own) => own.key === field.key))];
}

type Property = { caracteristicas?: Record<string, string> | null };

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Una característica por su nombre, sin fijarse en acentos ni mayúsculas. */
export function propertyValue(property: Property, name: string): string {
  const entry = Object.entries(property.caracteristicas ?? {}).find(([key]) => fold(key) === fold(name));
  return typeof entry?.[1] === "string" ? entry[1].trim() : "";
}

const MAX_AMENITIES = 15;

/** Amenidades de una propiedad, una por elemento. */
export function propertyAmenities(property: Property): string[] {
  const text = propertyValue(property, "Amenidades") || propertyValue(property, "amenities");
  const items = text.split(/[\n,;•]+/).map((item) => item.trim()).filter(Boolean);
  return items.filter((item, index) => items.findIndex((other) => fold(other) === fold(item)) === index).slice(0, MAX_AMENITIES);
}

const isRent = (property: Property) => fold(propertyValue(property, "Operación")).startsWith("rent");

type Question = { keys: string[]; text: string };

/** Lo que falta preguntar, en el orden en que sirve para vender. */
export function missingQuestions(ficha: Record<string, unknown>, shown: Property[]): Question[] {
  const known = (...keys: string[]) => keys.some((key) => String(ficha[key] ?? "").trim() !== "");
  const several = shown.length !== 1;
  const rents = shown.length > 0 && shown.every(isRent);
  const mixed = shown.length === 0 || (shown.some(isRent) && !rents);
  const wantsRent = rents || /rent/i.test(String(ficha.operacion ?? ""));
  const questions: (Question | false)[] = [
    several && shown.length > 0 && { keys: ["propiedad_interes"], text: "¿Cuál te interesó más?" },
    mixed && { keys: ["operacion"], text: "¿Buscas comprar o rentar?" },
    !wantsRent && { keys: ["forma_pago", "tipo_credito"], text: "¿Cómo piensas pagar: de contado, Infonavit, FOVISSSTE o crédito bancario?" },
    several && { keys: ["zona_interes", "ubicacion"], text: "¿En qué zona te gustaría?" },
    { keys: ["presupuesto"], text: wantsRent ? "¿Cuál es tu presupuesto al mes?" : "¿Cuál es tu presupuesto aproximado?" },
    { keys: ["plazo"], text: wantsRent ? "¿Para cuándo te quieres cambiar?" : "¿Para cuándo la necesitas?" },
    several && { keys: ["recamaras"], text: "¿Cuántas recámaras necesitas?" },
    { keys: ["disponibilidad"], text: "¿Qué día te queda bien para visitarla?" },
  ];
  return questions.filter((question): question is Question => Boolean(question) && !known(...(question as Question).keys));
}

/** Dos por mensaje: con más, la gente deja de contestar. */
const PER_MESSAGE = 2;

/**
 * Cierre del envío de propiedades: pregunta lo que falta y nunca repite algo que
 * ya se le preguntó en este chat. Vacío cuando no queda nada que preguntar.
 */
export function profilingMessage(ficha: Record<string, unknown>, shown: Property[], alreadySent: string[]): string {
  const asked = alreadySent.join("\n");
  const next = missingQuestions(ficha, shown).filter((question) => !asked.includes(question.text)).slice(0, PER_MESSAGE);
  if (next.length === 0) return "";
  return ["Para decirte cuál te conviene más, cuéntame:", "", ...next.map((question) => `• ${question.text}`)].join("\n");
}

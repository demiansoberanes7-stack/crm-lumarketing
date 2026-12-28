import { formAnswers } from "@/lib/lead-questions";
import { normalizeLeadPhone } from "@/lib/global-channel/lead";

/** Lo que responde Meta por cada envío de un formulario instantáneo. */
export type MetaAnswer = { name: string; values: string[] };

export type FormLeadContext = {
  formName: string | null;
  campaignName: string | null;
  adName: string | null;
  platform: string | null;
  /** Quién entrega el formulario, para la nota. */
  provider?: "Meta" | "Google Ads";
};

export type ParsedFormLead = {
  name: string;
  /** Con lada internacional; null si no lo dejó o no es un teléfono. */
  phone: string | null;
  email: string | null;
  note: string;
  ficha: Record<string, string>;
};

const PLATFORMS: Record<string, string> = { fb: "Facebook", ig: "Instagram" };
const LABELS: Record<string, string> = {
  full_name: "Nombre completo",
  first_name: "Nombre",
  last_name: "Apellido",
  phone_number: "Teléfono",
  phone: "Teléfono",
  work_phone_number: "Teléfono del trabajo",
  whatsapp_number: "WhatsApp",
  email: "Correo",
  work_email: "Correo del trabajo",
  city: "Ciudad",
  state: "Estado",
  zip_code: "Código postal",
  post_code: "Código postal",
  street_address: "Dirección",
  company_name: "Empresa",
  job_title: "Puesto",
};
const FULL_NAME = ["full_name", "nombre_completo", "nombre"];
const PHONE = ["phone_number", "phone", "whatsapp_number", "teléfono", "telefono", "work_phone_number"];
const EMAIL = ["email", "correo", "correo_electrónico", "correo_electronico", "work_email"];

/** Meta manda las preguntas propias como `¿qué_zona_te_interesa?`. */
export function questionLabel(name: string): string {
  const known = LABELS[name.toLowerCase()];
  if (known) return known;
  const text = name.replace(/_/g, " ").trim();
  return text.replace(/\p{L}/u, (letter) => letter.toUpperCase());
}

/** La herramienta de pruebas de Meta rellena con «<test lead: dummy data for …>». */
export function isTestLead(answers: MetaAnswer[]): boolean {
  return answers.some((answer) => answer.values.some((value) => value.startsWith("<test lead:")));
}

export function platformLabel(platform: string | null): string | null {
  return platform ? PLATFORMS[platform.toLowerCase()] ?? platform : null;
}

export function parseFormLead(answers: MetaAnswer[], context: FormLeadContext): ParsedFormLead {
  const find = (keys: string[]) => {
    for (const key of keys) {
      const value = answers.find((answer) => answer.name.toLowerCase() === key)?.values.join(", ").trim();
      if (value) return value;
    }
    return null;
  };

  const digits = normalizeLeadPhone(find(PHONE) ?? "");
  const phone = /^\d{11,15}$/.test(digits) ? digits : null;
  const rawEmail = find(EMAIL)?.toLowerCase() ?? null;
  const email = rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;
  const fullName = find(FULL_NAME) ?? [find(["first_name"]), find(["last_name"])].filter(Boolean).join(" ");
  const name = isTestLead(answers) ? "Prueba de Meta" : fullName || email || phone || "Sin nombre";

  const origin: [string, string | null][] = [
    ["Campaña", context.campaignName],
    ["Anuncio", context.adName],
    ["Plataforma", platformLabel(context.platform)],
  ];
  const note = [
    `Llenó el formulario de ${context.provider ?? "Meta"}${context.formName ? ` «${context.formName}»` : ""}.`,
    ...origin.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`),
    ...answers.map((answer) => `${questionLabel(answer.name)}: ${answer.values.join(", ")}`),
  ].join("\n");

  const ficha: [string, string | null][] = [
    ["email", email],
    ...Object.entries(formAnswers(isTestLead(answers) ? [] : answers)),
    ["campaña", context.campaignName],
    ["anuncio", context.adName],
    ["formulario", context.formName],
  ];
  return {
    name: name.slice(0, 120),
    phone,
    email,
    note,
    ficha: Object.fromEntries(ficha.filter((entry): entry is [string, string] => Boolean(entry[1]))),
  };
}

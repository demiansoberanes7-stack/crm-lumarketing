import { normalizeMedium } from "@/lib/contact-medium";

export type ContactStageStatus = "loading" | "ready" | "empty" | "failed";

/** El formulario permite espacios y signos; la identidad WhatsApp siempre va en dígitos. */
export function normalizeContactPhone(value: string): string {
  return value.trim().replace(/\D/g, "");
}

export function contactCreationBlockers(input: {
  name: string;
  phone: string;
  medium: string;
  mediumDetail: string;
  stageStatus: ContactStageStatus;
}): string[] {
  const blockers: string[] = [];
  const name = input.name.trim();
  const digits = input.phone.replace(/\D/g, "");

  if (!name) blockers.push("Captura el nombre en Datos básicos.");
  else if (name.length > 120) blockers.push("El nombre admite hasta 120 caracteres.");

  if (digits.length < 11 || digits.length > 15) {
    blockers.push("Captura el teléfono con código de país (11–15 dígitos; por ejemplo, 52 seguido del número) en Datos básicos.");
  }

  const medium = normalizeMedium({ medium: input.medium, mediumDetail: input.mediumDetail });
  if (!medium.ok) blockers.push(medium.error);

  if (input.stageStatus === "loading") blockers.push("Espera a que carguen las etapas del Pipeline.");
  else if (input.stageStatus === "failed") blockers.push("No se pudieron cargar las etapas del Pipeline.");
  else if (input.stageStatus === "empty") blockers.push("Crea una etapa abierta en el Pipeline antes de registrar clientes.");

  return blockers;
}

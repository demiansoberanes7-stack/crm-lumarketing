import type { BusinessContext } from "@/lib/tenant/context";
import { newId } from "@/lib/db/ids";
import { normalizeMx } from "@/modules/contacts/domain/phone";
import { contactEffects } from "@/modules/contacts/infrastructure/contact-effects";
import {
  ensurePipelineReady,
  insertImportedContact,
  listStagesByName,
} from "@/modules/contacts/infrastructure/contact-query-repository";

const VALID_SOURCES = new Set([
  "anuncio",
  "organico",
  "referido",
  "conocido",
  "compra",
  "otro",
]);

/** Mapea headers comunes del CSV a campos internos. */
function mapRow(row: Record<string, string>): { name: string; phone: string; notes?: string; source?: string; stage?: string } | null {
  const name = row["nombre"] || row["name"] || row["nombre_completo"] || row["full_name"] || "";
  const phone =
    row["telefono"] || row["teléfono"] || row["phone"] || row["whatsapp"] || row["numero"] || row["número"] || "";
  const notes = row["notas"] || row["notes"] || row["observaciones"] || "";
  const source = row["fuente"] || row["source"] || "";
  const stage = row["etapa"] || row["stage"] || "";
  if (!name.trim() || !phone.trim()) return null;
  return {
    name: name.trim().slice(0, 120),
    phone: phone.replace(/[\s\-()+.]/g, ""),
    notes: notes.trim().slice(0, 4000) || undefined,
    source: source.trim() || undefined,
    stage: stage.trim() || undefined,
  };
}

export type ImportContactsResult = {
  imported: number;
  skipped: number;
  errors: { row: number; message: string }[];
};

/** Importación CSV: alta, lead y webhook por fila, con los mismos límites. */
export async function importContacts(
  ctx: BusinessContext,
  rows: Record<string, string>[]
): Promise<ImportContactsResult> {
  await ensurePipelineReady();
  const stages = await listStagesByName(ctx.organizationId, "prospectos");
  const stageByName = new Map(stages.map((s) => [s.name.toLowerCase(), s.id]));

  let imported = 0;
  let skipped = 0;
  const errors: { row: number; message: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) { skipped++; continue; }
    const mapped = mapRow(row);
    if (!mapped) {
      skipped++;
      errors.push({ row: i + 2, message: "Falta nombre o teléfono" });
      continue;
    }
    if (!/^\d{7,15}$/.test(mapped.phone)) {
      skipped++;
      errors.push({ row: i + 2, message: `Teléfono inválido: ${mapped.phone}` });
      continue;
    }

    const phone = normalizeMx(mapped.phone);
    const contactId = newId("contact");

    try {
      const existing = await insertImportedContact({
        id: contactId,
        organizationId: ctx.organizationId,
        name: mapped.name,
        phone,
        source: VALID_SOURCES.has(mapped.source ?? "") ? mapped.source ?? null : null,
        notes: mapped.notes ?? null,
      });
      if (!existing) {
        skipped++; // duplicado
        continue;
      }

      const stageId = mapped.stage ? (stageByName.get(mapped.stage.toLowerCase()) ?? undefined) : undefined;
      await contactEffects.createLead({
        organizationId: ctx.organizationId,
        contactId: existing.id,
        stageId,
        source: "dueno",
        actorUserId: ctx.userId,
      });

      contactEffects.publishContactCreated(ctx.organizationId, {
        contact: { id: existing.id, name: existing.name, phone: existing.phone },
      });

      imported++;
    } catch (err) {
      skipped++;
      errors.push({ row: i + 2, message: err instanceof Error ? err.message : "Error al insertar" });
    }
  }

  return { imported, skipped, errors: errors.slice(0, 50) };
}

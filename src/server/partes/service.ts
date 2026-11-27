import { and, asc, eq, ilike, inArray, isNull, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { decryptField, encryptField, maskIdentifier } from "@/lib/field-crypto";

export type ParteKind = "fisica" | "moral";

export type ParteDto = {
  id: string;
  name: string;
  kind: ParteKind;
  contactId: string | null;
  notes: string | null;
  rfcMasked: string | null;
  curpMasked: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ParteOwnerDto = {
  parteId: string;
  name: string;
  kind: ParteKind;
  ownershipPercent: number | null;
  validFrom: string | null;
  validTo: string | null;
};

export type ParteOwnerRow = ParteOwnerDto & { propertyId: string };

export type CreateParteInput = {
  name: string;
  kind: ParteKind;
  contactId?: string | null;
  rfc?: string | null;
  curp?: string | null;
  notes?: string | null;
};

export type PatchParteInput = Partial<CreateParteInput>;

type ParteRow = typeof schema.parteInmobiliaria.$inferSelect;

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toUpperCase();
}

function rowRfc(row: ParteRow): string | null {
  if (!row.rfcCipher || !row.rfcIv || !row.rfcTag) return null;
  return decryptField({ cipher: row.rfcCipher, iv: row.rfcIv, tag: row.rfcTag });
}

function rowCurp(row: ParteRow): string | null {
  if (!row.curpCipher || !row.curpIv || !row.curpTag) return null;
  return decryptField({ cipher: row.curpCipher, iv: row.curpIv, tag: row.curpTag });
}

function toDto(row: ParteRow): ParteDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as ParteKind,
    contactId: row.contactId,
    notes: row.notes,
    rfcMasked: maskIdentifier(rowRfc(row)),
    curpMasked: maskIdentifier(rowCurp(row)),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function assertContactInOrg(organizationId: string, contactId: string): Promise<boolean> {
  const [contact] = await getDb()
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        eq(schema.contact.id, contactId)
      )
    )
    .limit(1);
  return Boolean(contact);
}

export async function createParte(input: {
  organizationId: string;
  userId: string;
  data: CreateParteInput;
}): Promise<{ ok: true; parte: ParteDto } | { ok: false; code: "contact_not_found" }> {
  if (input.data.contactId) {
    if (!(await assertContactInOrg(input.organizationId, input.data.contactId))) {
      return { ok: false, code: "contact_not_found" };
    }
  }
  const rfc = encryptField(input.data.rfc);
  const curp = encryptField(input.data.curp);
  const [row] = await getDb()
    .insert(schema.parteInmobiliaria)
    .values({
      id: newId("parteInmobiliaria"),
      organizationId: input.organizationId,
      contactId: input.data.contactId ?? null,
      kind: input.data.kind,
      name: input.data.name,
      normalizedName: normalizeName(input.data.name),
      rfcCipher: rfc?.cipher ?? null,
      rfcIv: rfc?.iv ?? null,
      rfcTag: rfc?.tag ?? null,
      curpCipher: curp?.cipher ?? null,
      curpIv: curp?.iv ?? null,
      curpTag: curp?.tag ?? null,
      notes: input.data.notes ?? null,
      createdBy: input.userId,
      updatedAt: new Date(),
    })
    .returning();
  return { ok: true, parte: toDto(row!) };
}

export async function patchParte(input: {
  organizationId: string;
  parteId: string;
  data: PatchParteInput;
}): Promise<
  { ok: true; parte: ParteDto } | { ok: false; code: "not_found" | "contact_not_found" }
> {
  const [existing] = await getDb()
    .select({ id: schema.parteInmobiliaria.id })
    .from(schema.parteInmobiliaria)
    .where(
      scoped(
        schema.parteInmobiliaria.organizationId,
        input.organizationId,
        eq(schema.parteInmobiliaria.id, input.parteId)
      )
    )
    .limit(1);
  if (!existing) return { ok: false, code: "not_found" };

  if (input.data.contactId) {
    if (!(await assertContactInOrg(input.organizationId, input.data.contactId))) {
      return { ok: false, code: "contact_not_found" };
    }
  }

  const values: Partial<typeof schema.parteInmobiliaria.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.data.name !== undefined) {
    values.name = input.data.name;
    values.normalizedName = normalizeName(input.data.name);
  }
  if (input.data.kind !== undefined) values.kind = input.data.kind;
  if (input.data.contactId !== undefined) values.contactId = input.data.contactId;
  if (input.data.notes !== undefined) values.notes = input.data.notes;
  if (input.data.rfc !== undefined) {
    const rfc = encryptField(input.data.rfc);
    values.rfcCipher = rfc?.cipher ?? null;
    values.rfcIv = rfc?.iv ?? null;
    values.rfcTag = rfc?.tag ?? null;
  }
  if (input.data.curp !== undefined) {
    const curp = encryptField(input.data.curp);
    values.curpCipher = curp?.cipher ?? null;
    values.curpIv = curp?.iv ?? null;
    values.curpTag = curp?.tag ?? null;
  }

  const [row] = await getDb()
    .update(schema.parteInmobiliaria)
    .set(values)
    .where(
      scoped(
        schema.parteInmobiliaria.organizationId,
        input.organizationId,
        eq(schema.parteInmobiliaria.id, input.parteId)
      )
    )
    .returning();
  return { ok: true, parte: toDto(row!) };
}

export async function getParte(
  organizationId: string,
  parteId: string
): Promise<ParteDto | null> {
  const [row] = await getDb()
    .select()
    .from(schema.parteInmobiliaria)
    .where(
      scoped(
        schema.parteInmobiliaria.organizationId,
        organizationId,
        eq(schema.parteInmobiliaria.id, parteId)
      )
    )
    .limit(1);
  return row ? toDto(row) : null;
}

export async function listPartes(
  organizationId: string,
  filters: { limit: number; offset: number; q?: string }
): Promise<ParteDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.parteInmobiliaria)
    .where(
      scoped(
        schema.parteInmobiliaria.organizationId,
        organizationId,
        filters.q
          ? or(
              ilike(schema.parteInmobiliaria.name, `%${filters.q}%`),
              ilike(schema.parteInmobiliaria.normalizedName, `%${filters.q}%`)
            )
          : undefined
      )
    )
    .orderBy(asc(schema.parteInmobiliaria.normalizedName), asc(schema.parteInmobiliaria.id))
    .limit(filters.limit)
    .offset(filters.offset);
  return rows.map(toDto);
}

export async function revealParte(input: {
  organizationId: string;
  actorUserId: string;
  parteId: string;
  fields: Array<"rfc" | "curp">;
  reason: string;
}): Promise<
  { ok: true; rfc?: string; curp?: string } | { ok: false; code: "not_found" }
> {
  const [row] = await getDb()
    .select()
    .from(schema.parteInmobiliaria)
    .where(
      scoped(
        schema.parteInmobiliaria.organizationId,
        input.organizationId,
        eq(schema.parteInmobiliaria.id, input.parteId)
      )
    )
    .limit(1);
  if (!row) return { ok: false, code: "not_found" };

  const rfc = input.fields.includes("rfc") ? (rowRfc(row) ?? undefined) : undefined;
  const curp = input.fields.includes("curp") ? (rowCurp(row) ?? undefined) : undefined;

  await getDb().insert(schema.accesoBitacora).values({
    id: newId("accesoBitacora"),
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    resourceType: "parte_inmobiliaria",
    resourceId: input.parteId,
    action: input.fields.join(","),
    result: "permitido",
    reason: input.reason.trim(),
  });

  return { ok: true, rfc, curp };
}

export async function assignParteToProperty(input: {
  organizationId: string;
  propertyId: string;
  parteId: string;
  userId: string;
  ownershipPercent?: number | null;
  validFrom?: Date | null;
  validTo?: Date | null;
}): Promise<
  | { ok: true; id: string; created: boolean }
  | { ok: false; code: "property_not_found" | "parte_not_found" }
> {
  const db = getDb();
  try {
    return await db.transaction(async (tx) => {
      const [propertyRow] = await tx
        .select({ id: schema.property.id })
        .from(schema.property)
        .where(
          scoped(
            schema.property.organizationId,
            input.organizationId,
            eq(schema.property.id, input.propertyId),
            isNull(schema.property.archivedAt)
          )
        )
        .for("update")
        .limit(1);
      if (!propertyRow) return { ok: false, code: "property_not_found" } as const;

      const [parteRow] = await tx
        .select({ id: schema.parteInmobiliaria.id })
        .from(schema.parteInmobiliaria)
        .where(
          scoped(
            schema.parteInmobiliaria.organizationId,
            input.organizationId,
            eq(schema.parteInmobiliaria.id, input.parteId)
          )
        )
        .limit(1);
      if (!parteRow) return { ok: false, code: "parte_not_found" } as const;

      const [existing] = await tx
        .select({ id: schema.propiedadTitular.id })
        .from(schema.propiedadTitular)
        .where(
          and(
            scoped(schema.propiedadTitular.organizationId, input.organizationId),
            eq(schema.propiedadTitular.propertyId, input.propertyId),
            eq(schema.propiedadTitular.parteId, input.parteId)
          )
        )
        .limit(1);
      if (existing) return { ok: true, id: existing.id, created: false } as const;

      const id = newId("propiedadTitular");
      await tx.insert(schema.propiedadTitular).values({
        id,
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        parteId: input.parteId,
        ownershipPercent: input.ownershipPercent ?? null,
        validFrom: input.validFrom ?? null,
        validTo: input.validTo ?? null,
        createdBy: input.userId,
      });
      return { ok: true, id, created: true } as const;
    });
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    if (code === "23505") {
      const [existing] = await db
        .select({ id: schema.propiedadTitular.id })
        .from(schema.propiedadTitular)
        .where(
          and(
            scoped(schema.propiedadTitular.organizationId, input.organizationId),
            eq(schema.propiedadTitular.propertyId, input.propertyId),
            eq(schema.propiedadTitular.parteId, input.parteId)
          )
        )
        .limit(1);
      if (existing) return { ok: true, id: existing.id, created: false };
    }
    throw error;
  }
}

export async function removeParteFromProperty(
  organizationId: string,
  propertyId: string,
  parteId: string
): Promise<boolean> {
  const [deleted] = await getDb()
    .delete(schema.propiedadTitular)
    .where(
      and(
        scoped(schema.propiedadTitular.organizationId, organizationId),
        eq(schema.propiedadTitular.propertyId, propertyId),
        eq(schema.propiedadTitular.parteId, parteId)
      )
    )
    .returning({ id: schema.propiedadTitular.id });
  return Boolean(deleted);
}

export async function listOwnersForProperties(
  organizationId: string,
  propertyIds: string[]
): Promise<ParteOwnerRow[]> {
  if (propertyIds.length === 0) return [];
  const rows = await getDb()
    .select({
      propertyId: schema.propiedadTitular.propertyId,
      parteId: schema.propiedadTitular.parteId,
      name: schema.parteInmobiliaria.name,
      kind: schema.parteInmobiliaria.kind,
      ownershipPercent: schema.propiedadTitular.ownershipPercent,
      validFrom: schema.propiedadTitular.validFrom,
      validTo: schema.propiedadTitular.validTo,
    })
    .from(schema.propiedadTitular)
    .innerJoin(
      schema.parteInmobiliaria,
      and(
        eq(schema.propiedadTitular.parteId, schema.parteInmobiliaria.id),
        eq(schema.propiedadTitular.organizationId, schema.parteInmobiliaria.organizationId)
      )
    )
    .where(
      and(
        scoped(schema.propiedadTitular.organizationId, organizationId),
        inArray(schema.propiedadTitular.propertyId, propertyIds)
      )
    )
    .orderBy(asc(schema.propiedadTitular.validFrom), asc(schema.propiedadTitular.id));

  return rows.map((row) => ({
    propertyId: row.propertyId,
    parteId: row.parteId,
    name: row.name,
    kind: row.kind as ParteKind,
    ownershipPercent:
      row.ownershipPercent === null ? null : Number(row.ownershipPercent),
    validFrom: row.validFrom?.toISOString() ?? null,
    validTo: row.validTo?.toISOString() ?? null,
  }));
}

export async function listPropertyOwners(
  organizationId: string,
  propertyId: string
): Promise<ParteOwnerDto[] | null> {
  const [propertyRow] = await getDb()
    .select({ id: schema.property.id })
    .from(schema.property)
    .where(
      scoped(
        schema.property.organizationId,
        organizationId,
        eq(schema.property.id, propertyId),
        isNull(schema.property.archivedAt)
      )
    )
    .limit(1);
  if (!propertyRow) return null;
  const rows = await listOwnersForProperties(organizationId, [propertyId]);
  return rows.map(({ propertyId: _propertyId, ...owner }) => owner);
}

import { createHash } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import {
  checkPropertyPhotoUpload,
  normalizePropertyPhotoAltText,
  propertyPhotoPath,
  propertyPhotoUrl,
} from "@/lib/property-images";
import { scoped } from "@/lib/db/tenant";
import { resolveMediaFile } from "@/server/media-path";
import { listOwnersForProperties, type ParteOwnerDto } from "@/server/partes/service";
import { normalizarRol, puede, type ContextoPropiedad, type SesionAutorizacion } from "@/server/permisos/policy";
import {
  validateListingTransition,
  type ListingStatus,
  type TransitionError,
} from "./transitions";
import type {
  CreatePropertyInput,
  CreatePropertyListingInput,
  PatchPropertyInput,
  PatchPropertyListingInput,
} from "./schema";

export type PropertyFilters = {
  limit: number;
  offset: number;
  operation?: "venta" | "renta";
  status?: ContextoPropiedad["estado"];
  city?: string;
  type?: "casa" | "departamento" | "terreno" | "local" | "otro";
};

export type PropertyListingDto = {
  id: string;
  operation: "venta" | "renta";
  priceCents: number;
  currency: "MXN" | "USD";
  status: ContextoPropiedad["estado"];
  createdAt: string;
};

export type PropertyDto = {
  id: string;
  code: string;
  type: "casa" | "departamento" | "terreno" | "local" | "otro";
  address: string;
  city: string;
  neighborhood: string;
  areaM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  parking: number | null;
  description: string | null;
  coordinates: { lat: number; lng: number } | null;
  createdAt: string;
  listings: PropertyListingDto[];
  assignments: Array<{
    userId: string;
    name: string;
    assignedAt: string;
  }>;
  photos: PropertyPhotoDto[];
  owners: ParteOwnerDto[];
};

export type PropertyPhotoDto = {
  id: string;
  url: string;
  mimeType: "image/jpeg" | "image/png";
  bytes: number;
  width: number | null;
  height: number | null;
  altText: string | null;
  position: number;
  isPrimary: boolean;
};

export type PropertyAssignmentDto = {
  id: string;
  userId: string | null;
  name: string;
  assignedByUserId: string | null;
  assignedAt: string;
  endedAt: string | null;
  endedByUserId: string | null;
  endReason: string | null;
};

function toDto(
  row: typeof schema.property.$inferSelect,
  listings: (typeof schema.propertyListing.$inferSelect)[],
  assignments: (typeof schema.propertyAssignment.$inferSelect)[],
  photos: (typeof schema.propertyPhoto.$inferSelect)[],
  owners: ParteOwnerDto[]
): PropertyDto {
  return {
    id: row.id,
    code: row.code,
    type: row.type as PropertyDto["type"],
    address: row.address,
    city: row.city,
    neighborhood: row.neighborhood,
    areaM2: row.areaM2 === null ? null : Number(row.areaM2),
    bedrooms: row.bedrooms,
    bathrooms: row.bathrooms === null ? null : Number(row.bathrooms),
    parking: row.parking,
    description: row.description,
    coordinates:
      row.latitude === null || row.longitude === null
        ? null
        : { lat: Number(row.latitude), lng: Number(row.longitude) },
    createdAt: row.createdAt.toISOString(),
    assignments: assignments
      .filter((assignment) => assignment.endedAt === null && assignment.assignedUserId !== null)
      .map((assignment) => ({
        userId: assignment.assignedUserId!,
        name: assignment.assignedUserName,
        assignedAt: assignment.assignedAt.toISOString(),
      })),
    photos: photos.map((photo) => ({
      id: photo.id,
      url: propertyPhotoUrl(photo.id),
      mimeType: photo.mimeType as PropertyPhotoDto["mimeType"],
      bytes: photo.bytes,
      width: photo.width,
      height: photo.height,
      altText: photo.altText,
      position: photo.position,
      isPrimary: photo.isPrimary,
    })),
    owners,
    listings: listings.map((listing) => ({
      id: listing.id,
      operation: listing.operation as PropertyListingDto["operation"],
      priceCents: listing.priceCents,
      currency: listing.currency as PropertyListingDto["currency"],
      status: listing.status as PropertyListingDto["status"],
      createdAt: listing.createdAt.toISOString(),
    })),
  };
}

function listingSubquery(
  organizationId: string,
  session: SesionAutorizacion,
  filters: Pick<PropertyFilters, "operation" | "status">
) {
  const role = normalizarRol(session.role);
  const assignedToAdvisor =
    role === "asesor"
      ? exists(
          getDb()
            .select({ id: schema.propertyAssignment.id })
            .from(schema.propertyAssignment)
            .where(
              and(
                scoped(schema.propertyAssignment.organizationId, organizationId),
                eq(schema.propertyAssignment.propertyId, schema.property.id),
                eq(schema.propertyAssignment.assignedUserId, session.userId),
                isNull(schema.propertyAssignment.endedAt)
              )
            )
        )
      : undefined;
  return exists(
    getDb()
      .select({ id: schema.propertyListing.id })
      .from(schema.propertyListing)
      .where(
        and(
          scoped(schema.propertyListing.organizationId, organizationId),
          eq(schema.propertyListing.propertyId, schema.property.id),
          role === "asesor"
            ? or(eq(schema.propertyListing.status, "activa"), assignedToAdvisor)
            : undefined,
          filters.operation
            ? eq(schema.propertyListing.operation, filters.operation)
            : undefined,
          filters.status ? eq(schema.propertyListing.status, filters.status) : undefined
        )
      )
  );
}

async function loadListings(
  organizationId: string,
  session: SesionAutorizacion,
  propertyIds: string[],
  filters: Pick<PropertyFilters, "operation" | "status">,
  assignedPropertyIds: string[]
) {
  if (propertyIds.length === 0) return [] as (typeof schema.propertyListing.$inferSelect)[];
  const role = normalizarRol(session.role);
  return getDb()
    .select()
    .from(schema.propertyListing)
    .where(
      and(
        scoped(schema.propertyListing.organizationId, organizationId),
        inArray(schema.propertyListing.propertyId, propertyIds),
        role === "asesor"
          ? or(
              eq(schema.propertyListing.status, "activa"),
              assignedPropertyIds.length > 0
                ? inArray(schema.propertyListing.propertyId, assignedPropertyIds)
                : undefined
            )
          : undefined,
        filters.operation
          ? eq(schema.propertyListing.operation, filters.operation)
          : undefined,
        filters.status ? eq(schema.propertyListing.status, filters.status) : undefined
      )
    )
    .orderBy(desc(schema.propertyListing.createdAt));
}

async function loadAssignments(organizationId: string, propertyIds: string[]) {
  if (propertyIds.length === 0) return [] as (typeof schema.propertyAssignment.$inferSelect)[];
  return getDb()
    .select()
    .from(schema.propertyAssignment)
    .where(
      and(
        scoped(schema.propertyAssignment.organizationId, organizationId),
        inArray(schema.propertyAssignment.propertyId, propertyIds)
      )
    )
    .orderBy(desc(schema.propertyAssignment.assignedAt));
}

async function loadPhotos(organizationId: string, propertyIds: string[]) {
  if (propertyIds.length === 0) return [] as (typeof schema.propertyPhoto.$inferSelect)[];
  return getDb()
    .select()
    .from(schema.propertyPhoto)
    .where(
      and(
        scoped(schema.propertyPhoto.organizationId, organizationId),
        inArray(schema.propertyPhoto.propertyId, propertyIds)
      )
    )
    .orderBy(asc(schema.propertyPhoto.position), asc(schema.propertyPhoto.createdAt));
}

export async function listProperties(
  organizationId: string,
  session: SesionAutorizacion,
  filters: PropertyFilters
): Promise<PropertyDto[]> {
  const role = normalizarRol(session.role);
  if (!role) return [];
  const predicates: (SQL | undefined)[] = [
    isNull(schema.property.archivedAt),
    filters.city ? ilike(schema.property.city, filters.city) : undefined,
    filters.type ? eq(schema.property.type, filters.type) : undefined,
    listingSubquery(organizationId, session, filters),
  ];
  const properties = await getDb()
    .select()
    .from(schema.property)
    .where(scoped(schema.property.organizationId, organizationId, ...predicates))
    .orderBy(desc(schema.property.createdAt), schema.property.id)
    .limit(filters.limit)
    .offset(filters.offset);
  const assignments = await loadAssignments(
    organizationId,
    properties.map((row) => row.id)
  );
  const photos = await loadPhotos(
    organizationId,
    properties.map((row) => row.id)
  );
  const ownerRows = await listOwnersForProperties(
    organizationId,
    properties.map((row) => row.id)
  );
  const byOwner = new Map<string, ParteOwnerDto[]>();
  for (const owner of ownerRows) {
    const current = byOwner.get(owner.propertyId) ?? [];
    const { propertyId: _propertyId, ...dto } = owner;
    current.push(dto);
    byOwner.set(owner.propertyId, current);
  }
  const byAssignment = new Map<string, typeof assignments>();
  for (const assignment of assignments) {
    const current = byAssignment.get(assignment.propertyId) ?? [];
    current.push(assignment);
    byAssignment.set(assignment.propertyId, current);
  }
  const assignedPropertyIds = properties
    .filter((row) =>
      byAssignment
        .get(row.id)
        ?.some((assignment) => assignment.assignedUserId === session.userId && assignment.endedAt === null)
    )
    .map((row) => row.id);
  const listings = await loadListings(
    organizationId,
    session,
    properties.map((row) => row.id),
    filters,
    assignedPropertyIds
  );
  const byProperty = new Map<string, typeof listings>();
  for (const listing of listings) {
    const current = byProperty.get(listing.propertyId) ?? [];
    current.push(listing);
    byProperty.set(listing.propertyId, current);
  }
  const byPhotos = new Map<string, typeof photos>();
  for (const photo of photos) {
    const current = byPhotos.get(photo.propertyId) ?? [];
    current.push(photo);
    byPhotos.set(photo.propertyId, current);
  }
  return properties
    .map((row) =>
      toDto(
        row,
        byProperty.get(row.id) ?? [],
        byAssignment.get(row.id) ?? [],
        byPhotos.get(row.id) ?? [],
        byOwner.get(row.id) ?? []
      )
    )
    .filter((row) =>
      row.listings.some((listing) =>
        puede(
          session,
          "ver",
          "propiedad",
          {
            estado: listing.status,
            asignadoAUserId:
              row.assignments.find((assignment) => assignment.userId === session.userId)?.userId ?? null,
          }
        )
      )
    );
}

export async function getProperty(
  organizationId: string,
  session: SesionAutorizacion,
  propertyId: string
): Promise<PropertyDto | null> {
  const role = normalizarRol(session.role);
  if (!role) return null;
  const [row] = await getDb()
    .select()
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
  if (!row) return null;
  const assignments = await loadAssignments(organizationId, [propertyId]);
  const isAssigned = assignments.some(
    (assignment) => assignment.assignedUserId === session.userId && assignment.endedAt === null
  );
  const listings = await loadListings(
    organizationId,
    session,
    [propertyId],
    {},
    isAssigned ? [propertyId] : []
  );
  const photos = await loadPhotos(organizationId, [propertyId]);
  const ownerRows = await listOwnersForProperties(organizationId, [propertyId]);
  const owners: ParteOwnerDto[] = ownerRows.map(
    ({ propertyId: _propertyId, ...owner }) => owner
  );
  const dto = toDto(row, listings, assignments, photos, owners);
  if (
    !dto.listings.some((listing) =>
      puede(session, "ver", "propiedad", {
        estado: listing.status,
        asignadoAUserId:
          dto.assignments.find((assignment) => assignment.userId === session.userId)?.userId ?? null,
      })
    )
  ) {
    return null;
  }
  return dto;
}

export type PropertyPhotoUploadResult =
  | { ok: true; photo: PropertyPhotoDto }
  | {
      ok: false;
      code: "not_found" | "too_large" | "not_an_image" | "limit_reached" | "storage_failed";
      message: string;
    };

function propertyPhotoToDto(row: typeof schema.propertyPhoto.$inferSelect): PropertyPhotoDto {
  return {
    id: row.id,
    url: propertyPhotoUrl(row.id),
    mimeType: row.mimeType as PropertyPhotoDto["mimeType"],
    bytes: row.bytes,
    width: row.width,
    height: row.height,
    altText: row.altText,
    position: row.position,
    isPrimary: row.isPrimary,
  };
}

async function lockPropertyPhotos(
  tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],
  organizationId: string,
  propertyId: string
) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:${propertyId}:property_photos`}))`
  );
}

export async function listPropertyPhotos(
  organizationId: string,
  propertyId: string
): Promise<PropertyPhotoDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.propertyPhoto)
    .where(
      scoped(
        schema.propertyPhoto.organizationId,
        organizationId,
        eq(schema.propertyPhoto.propertyId, propertyId)
      )
    )
    .orderBy(asc(schema.propertyPhoto.position), asc(schema.propertyPhoto.createdAt));
  return rows.map(propertyPhotoToDto);
}

export async function addPropertyPhoto(input: {
  organizationId: string;
  propertyId: string;
  userId: string;
  bytes: Uint8Array;
  altText?: string | null;
}): Promise<PropertyPhotoUploadResult> {
  const db = getDb();
  const photoId = newId("propertyPhoto");
  let fileToRemove: string | null = null;
  try {
    const result = await db.transaction(async (tx): Promise<PropertyPhotoUploadResult> => {
    await lockPropertyPhotos(tx, input.organizationId, input.propertyId);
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
    if (!propertyRow) {
      return { ok: false, code: "not_found", message: "Propiedad no encontrada" };
    }

    const [existing] = await tx
      .select({
        count: sql<number>`count(*)::int`,
        lastPosition: sql<number>`coalesce(max(${schema.propertyPhoto.position}), -1)::int`,
      })
      .from(schema.propertyPhoto)
      .where(
        scoped(
          schema.propertyPhoto.organizationId,
          input.organizationId,
          eq(schema.propertyPhoto.propertyId, input.propertyId)
        )
      );
    const existingCount = existing?.count ?? 0;
    const checked = checkPropertyPhotoUpload(input.bytes, existingCount);
    if (!checked.ok) {
      return {
        ok: false,
        code: checked.rejection.code,
        message: checked.rejection.message,
      };
    }

    const storagePath = propertyPhotoPath(input.propertyId, photoId, checked.mime);
    const absolute = resolveMediaFile(input.organizationId, ...storagePath.split("/"));
    if (absolute === null) {
      return {
        ok: false,
        code: "storage_failed",
        message: "La ruta de la foto no es válida.",
      };
    }

    try {
      await mkdir(dirname(absolute), { recursive: true });
      await writeFile(absolute, input.bytes);
      fileToRemove = absolute;
    } catch {
      return {
        ok: false,
        code: "storage_failed",
        message: "No se pudo guardar la foto en el almacenamiento privado del servidor.",
      };
    }

    try {
      const [row] = await tx
        .insert(schema.propertyPhoto)
        .values({
          id: photoId,
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          storagePath,
          mimeType: checked.mime,
          bytes: input.bytes.length,
          sha256: createHash("sha256").update(input.bytes).digest("hex"),
          width: checked.width,
          height: checked.height,
          altText: normalizePropertyPhotoAltText(input.altText),
          position: (existing?.lastPosition ?? -1) + 1,
          isPrimary: existingCount === 0,
          uploadedBy: input.userId,
        })
        .returning();
      return { ok: true, photo: propertyPhotoToDto(row!) };
    } catch (error) {
      await unlink(absolute).catch(() => undefined);
      throw error;
    }
    });
    fileToRemove = null;
    return result;
  } catch (error) {
    if (fileToRemove) await unlink(fileToRemove).catch(() => undefined);
    throw error;
  }
}

export type PropertyPhotoFileResult =
  | { ok: true; propertyId: string; bytes: Uint8Array; mimeType: PropertyPhotoDto["mimeType"] }
  | { ok: false; code: "not_found" | "unavailable" };

export async function readPropertyPhoto(
  organizationId: string,
  photoId: string
): Promise<PropertyPhotoFileResult> {
  const [row] = await getDb()
    .select()
    .from(schema.propertyPhoto)
    .where(
      scoped(
        schema.propertyPhoto.organizationId,
        organizationId,
        eq(schema.propertyPhoto.id, photoId)
      )
    )
    .limit(1);
  if (!row) return { ok: false, code: "not_found" };
  const absolute = resolveMediaFile(organizationId, ...row.storagePath.split("/"));
  if (absolute === null) return { ok: false, code: "unavailable" };
  let bytes: Buffer;
  try {
    bytes = await readFile(absolute);
  } catch {
    return { ok: false, code: "unavailable" };
  }
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length !== row.bytes || digest !== row.sha256) {
    return { ok: false, code: "unavailable" };
  }
  return {
    ok: true,
    propertyId: row.propertyId,
    bytes,
    mimeType: row.mimeType as PropertyPhotoDto["mimeType"],
  };
}

export async function deletePropertyPhoto(
  organizationId: string,
  photoId: string
): Promise<boolean> {
  const db = getDb();
  const deleted = await db.transaction(async (tx) => {
    const [initial] = await tx
      .select({ propertyId: schema.propertyPhoto.propertyId })
      .from(schema.propertyPhoto)
      .where(
        scoped(
          schema.propertyPhoto.organizationId,
          organizationId,
          eq(schema.propertyPhoto.id, photoId)
        )
      )
      .limit(1);
    if (!initial) return null;
    await lockPropertyPhotos(tx, organizationId, initial.propertyId);
    const [row] = await tx
      .select()
      .from(schema.propertyPhoto)
      .where(
        scoped(
          schema.propertyPhoto.organizationId,
          organizationId,
          eq(schema.propertyPhoto.id, photoId)
        )
      )
      .for("update")
      .limit(1);
    if (!row) return null;
    await tx
      .delete(schema.propertyPhoto)
      .where(
        scoped(
          schema.propertyPhoto.organizationId,
          organizationId,
          eq(schema.propertyPhoto.id, photoId)
        )
      );
    if (row.isPrimary) {
      const [next] = await tx
        .select({ id: schema.propertyPhoto.id })
        .from(schema.propertyPhoto)
        .where(
          and(
            scoped(schema.propertyPhoto.organizationId, organizationId),
            eq(schema.propertyPhoto.propertyId, row.propertyId)
          )
        )
        .orderBy(asc(schema.propertyPhoto.position), asc(schema.propertyPhoto.createdAt))
        .limit(1);
      if (next) {
        await tx
          .update(schema.propertyPhoto)
          .set({ isPrimary: true })
          .where(
            scoped(
              schema.propertyPhoto.organizationId,
              organizationId,
              eq(schema.propertyPhoto.id, next.id)
            )
          );
      }
    }
    return row.storagePath;
  });
  if (!deleted) return false;
  const absolute = resolveMediaFile(organizationId, ...deleted.split("/"));
  if (absolute !== null) await unlink(absolute).catch(() => undefined);
  return true;
}

export async function createProperty(
  organizationId: string,
  userId: string,
  input: CreatePropertyInput
): Promise<string> {
  const db = getDb();
  const propertyId = newId("property");
  const listingId = newId("propertyListing");
  await db.transaction(async (tx) => {
    await tx.insert(schema.property).values({
      id: propertyId,
      organizationId,
      code: input.property.code,
      type: input.property.type,
      address: input.property.address,
      city: input.property.city,
      neighborhood: input.property.neighborhood,
      areaM2: input.property.areaM2 ?? null,
      bedrooms: input.property.bedrooms ?? null,
      bathrooms: input.property.bathrooms ?? null,
      parking: input.property.parking ?? null,
      description: input.property.description ?? null,
      latitude: input.property.coordinates?.lat ?? null,
      longitude: input.property.coordinates?.lng ?? null,
      createdBy: userId,
      updatedAt: new Date(),
    });
    await tx.insert(schema.propertyListing).values({
      id: listingId,
      organizationId,
      propertyId,
      operation: input.listing.operation,
      priceCents: input.listing.priceCents,
      currency: input.listing.currency,
      status: "borrador",
      updatedAt: new Date(),
    });
  });
  return propertyId;
}

export async function createPropertyListing(
  organizationId: string,
  propertyId: string,
  input: CreatePropertyListingInput
): Promise<{ ok: true; id: string } | { ok: false; code: "not_found" | "duplicate_open_listing" }> {
  const db = getDb();
  const id = newId("propertyListing");
  try {
    const result = await db.transaction(async (tx) => {
      const [propertyRow] = await tx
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
        .for("update")
        .limit(1);
      if (!propertyRow) return { ok: false, code: "not_found" } as const;
      await tx.insert(schema.propertyListing).values({
        id,
        organizationId,
        propertyId,
        operation: input.operation,
        priceCents: input.priceCents,
        currency: input.currency,
        status: "borrador",
        updatedAt: new Date(),
      });
      return { ok: true, id } as const;
    });
    return result;
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    if (code === "23505") return { ok: false, code: "duplicate_open_listing" };
    throw error;
  }
}

export async function patchProperty(
  organizationId: string,
  propertyId: string,
  input: PatchPropertyInput["property"]
): Promise<boolean> {
  const values: Partial<typeof schema.property.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.code !== undefined) values.code = input.code;
  if (input.type !== undefined) values.type = input.type;
  if (input.address !== undefined) values.address = input.address;
  if (input.city !== undefined) values.city = input.city;
  if (input.neighborhood !== undefined) values.neighborhood = input.neighborhood;
  if (input.areaM2 !== undefined) values.areaM2 = input.areaM2;
  if (input.bedrooms !== undefined) values.bedrooms = input.bedrooms;
  if (input.bathrooms !== undefined) values.bathrooms = input.bathrooms;
  if (input.parking !== undefined) values.parking = input.parking;
  if (input.description !== undefined) values.description = input.description;
  if (input.coordinates !== undefined) {
    values.latitude = input.coordinates?.lat ?? null;
    values.longitude = input.coordinates?.lng ?? null;
  }
  const [updated] = await getDb()
    .update(schema.property)
    .set(values)
    .where(
      scoped(
        schema.property.organizationId,
        organizationId,
        eq(schema.property.id, propertyId),
        isNull(schema.property.archivedAt)
      )
    )
    .returning({ id: schema.property.id });
  return Boolean(updated);
}

export type AssignPropertyResult =
  | { ok: true; id: string; created: boolean }
  | { ok: false; code: "not_found" | "advisor_not_member" };

export async function assignPropertyToAdvisor(input: {
  organizationId: string;
  propertyId: string;
  advisorUserId: string;
  assignedByUserId: string;
}): Promise<AssignPropertyResult> {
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
      if (!propertyRow) return { ok: false, code: "not_found" } as const;

      const [member] = await tx
        .select({ role: schema.member.role, name: schema.user.name })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
        .where(
          and(
            scoped(schema.member.organizationId, input.organizationId),
            eq(schema.member.userId, input.advisorUserId),
            isNull(schema.member.suspendedAt)
          )
        )
        .limit(1);
      if (!member || !["member", "asesor"].includes(member.role)) {
        return { ok: false, code: "advisor_not_member" } as const;
      }

      const [existing] = await tx
        .select({ id: schema.propertyAssignment.id })
        .from(schema.propertyAssignment)
        .where(
          and(
            scoped(schema.propertyAssignment.organizationId, input.organizationId),
            eq(schema.propertyAssignment.propertyId, input.propertyId),
            eq(schema.propertyAssignment.assignedUserId, input.advisorUserId),
            isNull(schema.propertyAssignment.endedAt)
          )
        )
        .limit(1);
      if (existing) return { ok: true, id: existing.id, created: false } as const;

      const id = newId("propertyAssignment");
      await tx.insert(schema.propertyAssignment).values({
        id,
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        assignedUserId: input.advisorUserId,
        assignedUserName: member.name,
        assignedByUserId: input.assignedByUserId,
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
        .select({ id: schema.propertyAssignment.id })
        .from(schema.propertyAssignment)
        .where(
          and(
            scoped(schema.propertyAssignment.organizationId, input.organizationId),
            eq(schema.propertyAssignment.propertyId, input.propertyId),
            eq(schema.propertyAssignment.assignedUserId, input.advisorUserId),
            isNull(schema.propertyAssignment.endedAt)
          )
        )
        .limit(1);
      if (existing) return { ok: true, id: existing.id, created: false };
    }
    throw error;
  }
}

export async function endPropertyAssignment(input: {
  organizationId: string;
  propertyId: string;
  advisorUserId: string;
  endedByUserId: string;
  reason?: string | null;
}): Promise<boolean> {
  const [ended] = await getDb()
    .update(schema.propertyAssignment)
    .set({
      endedAt: new Date(),
      endedByUserId: input.endedByUserId,
      endReason: input.reason?.trim() || null,
    })
    .where(
      and(
        scoped(schema.propertyAssignment.organizationId, input.organizationId),
        eq(schema.propertyAssignment.propertyId, input.propertyId),
        eq(schema.propertyAssignment.assignedUserId, input.advisorUserId),
        isNull(schema.propertyAssignment.endedAt)
      )
    )
    .returning({ id: schema.propertyAssignment.id });
  return Boolean(ended);
}

export async function listPropertyAssignments(
  organizationId: string,
  propertyId: string
): Promise<PropertyAssignmentDto[] | null> {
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
  const rows = await loadAssignments(organizationId, [propertyId]);
  return rows.map((assignment) => ({
    id: assignment.id,
    userId: assignment.assignedUserId,
    name: assignment.assignedUserName,
    assignedByUserId: assignment.assignedByUserId,
    assignedAt: assignment.assignedAt.toISOString(),
    endedAt: assignment.endedAt?.toISOString() ?? null,
    endedByUserId: assignment.endedByUserId,
    endReason: assignment.endReason,
  }));
}

export async function isPropertyAssignedTo(
  organizationId: string,
  propertyId: string,
  userId: string
): Promise<boolean> {
  const [assignment] = await getDb()
    .select({ id: schema.propertyAssignment.id })
    .from(schema.propertyAssignment)
    .where(
      and(
        scoped(schema.propertyAssignment.organizationId, organizationId),
        eq(schema.propertyAssignment.propertyId, propertyId),
        eq(schema.propertyAssignment.assignedUserId, userId),
        isNull(schema.propertyAssignment.endedAt)
      )
    )
    .limit(1);
  return Boolean(assignment);
}

export async function canEditProperty(
  organizationId: string,
  session: SesionAutorizacion,
  propertyId: string
): Promise<boolean> {
  const role = normalizarRol(session.role);
  if (role === "administrador") return true;
  if (role !== "asesor") return false;
  const assigned = await isPropertyAssignedTo(organizationId, propertyId, session.userId);
  return puede(session, "editar", "propiedad", {
    estado: "borrador",
    asignadoAUserId: assigned ? session.userId : null,
  });
}

export async function getPropertyPhotoPropertyId(
  organizationId: string,
  photoId: string
): Promise<string | null> {
  const [photo] = await getDb()
    .select({ propertyId: schema.propertyPhoto.propertyId })
    .from(schema.propertyPhoto)
    .where(
      scoped(
        schema.propertyPhoto.organizationId,
        organizationId,
        eq(schema.propertyPhoto.id, photoId)
      )
    )
    .limit(1);
  return photo?.propertyId ?? null;
}

export type PatchPropertyListingResult =
  | { ok: true }
  | { ok: false; code: "not_found" | "stale_listing" };

/** Actualiza sólo importe/moneda; la operación y el estado tienen sus propios contratos. */
export async function patchPropertyListing(
  organizationId: string,
  listingId: string,
  input: PatchPropertyListingInput
): Promise<PatchPropertyListingResult> {
  return getDb().transaction(async (tx) => {
    const [listing] = await tx
      .select()
      .from(schema.propertyListing)
      .where(
        scoped(
          schema.propertyListing.organizationId,
          organizationId,
          eq(schema.propertyListing.id, listingId)
        )
      )
      .for("update")
      .limit(1);
    if (!listing) return { ok: false, code: "not_found" } as const;
    if (
      listing.priceCents !== input.expectedPriceCents
      || listing.currency !== input.expectedCurrency
    ) {
      return { ok: false, code: "stale_listing" } as const;
    }
    await tx
      .update(schema.propertyListing)
      .set({
        priceCents: input.priceCents,
        currency: input.currency,
        updatedAt: new Date(),
      })
      .where(
        and(
          scoped(schema.propertyListing.organizationId, organizationId),
          eq(schema.propertyListing.id, listingId),
          eq(schema.propertyListing.priceCents, input.expectedPriceCents),
          eq(schema.propertyListing.currency, input.expectedCurrency)
        )
      );
    return { ok: true as const };
  });
}

export type TransitionPropertyListingResult =
  | { ok: true }
  | { ok: false; code: "not_found" | "stale_status" | "duplicate_open_listing" | TransitionError };

export async function transitionPropertyListing(input: {
  organizationId: string;
  actorUserId: string;
  listingId: string;
  expectedStatus: ListingStatus;
  nextStatus: ListingStatus;
  reason?: string | null;
}): Promise<TransitionPropertyListingResult> {
  try {
    return await getDb().transaction(async (tx) => {
      const [listing] = await tx
        .select()
        .from(schema.propertyListing)
        .where(
          scoped(
            schema.propertyListing.organizationId,
            input.organizationId,
            eq(schema.propertyListing.id, input.listingId)
          )
        )
        .for("update")
        .limit(1);
      if (!listing) return { ok: false, code: "not_found" } as const;
      if (listing.status !== input.expectedStatus) {
        return { ok: false, code: "stale_status" } as const;
      }

      let contractActivated = false;
      if (input.nextStatus === "rentada") {
        const [contract] = await tx
          .select({ id: schema.rentalContract.id })
          .from(schema.rentalContract)
          .where(
            and(
              scoped(schema.rentalContract.organizationId, input.organizationId),
              eq(schema.rentalContract.listingId, listing.id),
              inArray(schema.rentalContract.status, ["vigente", "por_vencer"])
            )
          )
          .limit(1);
        contractActivated = Boolean(contract);
      }

      const transition = validateListingTransition({
        from: listing.status as ListingStatus,
        to: input.nextStatus,
        operation: listing.operation as "venta" | "renta",
        reason: input.reason,
        contractActivated,
      });
      if (!transition.ok) return transition;

      const [updated] = await tx
        .update(schema.propertyListing)
        .set({ status: input.nextStatus, updatedAt: new Date() })
        .where(
          scoped(
            schema.propertyListing.organizationId,
            input.organizationId,
            eq(schema.propertyListing.id, input.listingId),
            eq(schema.propertyListing.status, input.expectedStatus)
          )
        )
        .returning({ id: schema.propertyListing.id });
      if (!updated) return { ok: false, code: "stale_status" } as const;

      await tx.insert(schema.propertyListingEvent).values({
        id: newId("propertyListingEvent"),
        organizationId: input.organizationId,
        propertyListingId: listing.id,
        fromStatus: listing.status,
        toStatus: input.nextStatus,
        actorUserId: input.actorUserId,
        reason: input.reason?.trim() || null,
      });
      return { ok: true } as const;
    });
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    if (code === "23505") return { ok: false, code: "duplicate_open_listing" };
    throw error;
  }
}

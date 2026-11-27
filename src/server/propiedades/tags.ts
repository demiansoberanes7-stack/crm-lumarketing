import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

export type PropertyTagDto = {
  id: string;
  name: string;
  kind: "comercial" | "interna";
  color: string;
  createdAt: string;
};

export async function listTags(organizationId: string): Promise<PropertyTagDto[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.propertyTag)
    .where(scoped(schema.propertyTag.organizationId, organizationId))
    .orderBy(asc(schema.propertyTag.name));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind as "comercial" | "interna",
    color: r.color,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createTag(
  organizationId: string,
  input: { name: string; kind: "comercial" | "interna"; color: string }
): Promise<PropertyTagDto> {
  const db = getDb();
  const id = newId("propertyTag");
  const [row] = await db
    .insert(schema.propertyTag)
    .values({
      id,
      organizationId,
      name: input.name.trim(),
      kind: input.kind,
      color: input.color.trim() || "slate",
    })
    .returning();
  return {
    id: row!.id,
    name: row!.name,
    kind: row!.kind as "comercial" | "interna",
    color: row!.color,
    createdAt: row!.createdAt.toISOString(),
  };
}

export async function deleteTag(organizationId: string, tagId: string): Promise<boolean> {
  const db = getDb();
  const deleted = await db
    .delete(schema.propertyTag)
    .where(and(scoped(schema.propertyTag.organizationId, organizationId), eq(schema.propertyTag.id, tagId)))
    .returning({ id: schema.propertyTag.id });
  return deleted.length > 0;
}

export async function listTagsForProperty(
  organizationId: string,
  propertyId: string,
  includeInternal = true
): Promise<PropertyTagDto[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.propertyTag.id,
      name: schema.propertyTag.name,
      kind: schema.propertyTag.kind,
      color: schema.propertyTag.color,
      createdAt: schema.propertyTag.createdAt,
    })
    .from(schema.propertyTagAssignment)
    .innerJoin(
      schema.propertyTag,
      and(
        eq(schema.propertyTag.organizationId, schema.propertyTagAssignment.organizationId),
        eq(schema.propertyTag.id, schema.propertyTagAssignment.tagId)
      )
    )
    .where(
      and(
        scoped(schema.propertyTagAssignment.organizationId, organizationId),
        eq(schema.propertyTagAssignment.propertyId, propertyId)
      )
    )
    .orderBy(asc(schema.propertyTag.name));

  return rows
    .filter((r) => includeInternal || r.kind !== "interna")
    .map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind as "comercial" | "interna",
      color: r.color,
      createdAt: r.createdAt.toISOString(),
    }));
}

export async function assignTagToProperty(
  organizationId: string,
  propertyId: string,
  tagId: string,
  userId: string
): Promise<void> {
  const db = getDb();
  await db
    .insert(schema.propertyTagAssignment)
    .values({
      id: newId("propertyTagAssignment"),
      organizationId,
      propertyId,
      tagId,
      createdBy: userId,
    })
    .onConflictDoNothing();
}

export async function removeTagFromProperty(
  organizationId: string,
  propertyId: string,
  tagId: string
): Promise<boolean> {
  const db = getDb();
  const deleted = await db
    .delete(schema.propertyTagAssignment)
    .where(
      and(
        scoped(schema.propertyTagAssignment.organizationId, organizationId),
        eq(schema.propertyTagAssignment.propertyId, propertyId),
        eq(schema.propertyTagAssignment.tagId, tagId)
      )
    )
    .returning({ id: schema.propertyTagAssignment.id });
  return deleted.length > 0;
}

/** Tablas exclusivamente propiedad del módulo Insumos + Instructivos. */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { catalogProduct, organization } from "@/lib/db/schema";

export type ModuloInsumosLine = {
  id: string;
  materialId: string | null;
  sourceCostLineId: string | null;
  name: string;
  quantity: string | null;
  unit: string;
  unitPriceCents: number | null;
  wastePercent: string | null;
};

export const moduloInsumosMaterial = pgTable(
  "modulo_insumos_material",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    unit: varchar("unit", { length: 16 }).notNull(),
    unitPriceCents: integer("unit_price_cents"),
    minimumQuantity: numeric("minimum_quantity", { precision: 14, scale: 4 }),
    active: boolean("active").notNull().default(true),
    inventoryInitializedAt: timestamp("inventory_initialized_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("modulo_insumos_material_org_name_unit_uq").on(t.organizationId, t.name, t.unit),
    index("modulo_insumos_material_org_active_idx").on(t.organizationId, t.active, t.name),
  ]
);

export const moduloInsumosInstructive = pgTable(
  "modulo_insumos_instructive",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    productId: varchar("product_id", { length: 255 }).references(() => catalogProduct.id, { onDelete: "set null" }),
    name: varchar("name", { length: 255 }).notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    /** Borrado que conserva las elaboraciones hechas con él. */
    deletedAt: timestamp("deleted_at"),
  },
  (t) => [
    index("modulo_insumos_instruction_org_idx").on(t.organizationId, t.active, t.name),
    index("modulo_insumos_instruction_product_idx").on(t.productId),
  ]
);

export const moduloInsumosInstructionVersion = pgTable(
  "modulo_insumos_instruction_version",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    instructionId: varchar("instruction_id", { length: 255 })
      .notNull()
      .references(() => moduloInsumosInstructive.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    instructionsText: text("instructions_text").notNull().default(""),
    lines: jsonb("lines").$type<ModuloInsumosLine[]>().notNull().default([]),
    sourceRecipeHash: varchar("source_recipe_hash", { length: 64 }),
    sourceRecipeUpdatedAt: timestamp("source_recipe_updated_at"),
    createdBy: varchar("created_by", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("modulo_insumos_instruction_version_uq").on(t.organizationId, t.instructionId, t.version),
    index("modulo_insumos_instruction_version_latest_idx").on(t.instructionId, t.version),
  ]
);

export const moduloInsumosProduction = pgTable(
  "modulo_insumos_production",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    instructionId: varchar("instruction_id", { length: 255 })
      .notNull()
      .references(() => moduloInsumosInstructive.id, { onDelete: "restrict" }),
    instructionVersionId: varchar("instruction_version_id", { length: 255 })
      .notNull()
      .references(() => moduloInsumosInstructionVersion.id, { onDelete: "restrict" }),
    productId: varchar("product_id", { length: 255 }).references(() => catalogProduct.id, { onDelete: "set null" }),
    pieces: integer("pieces").notNull(),
    costCents: integer("cost_cents").notNull(),
    wasteCostCents: integer("waste_cost_cents").notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
    createdBy: varchar("created_by", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    archivedAt: timestamp("archived_at"),
  },
  (t) => [
    uniqueIndex("modulo_insumos_production_org_idempotency_uq").on(t.organizationId, t.idempotencyKey),
    index("modulo_insumos_production_org_date_idx").on(t.organizationId, t.createdAt),
    check("modulo_insumos_production_pieces_check", sql`${t.pieces} >= 0`),
  ]
);

export const moduloInsumosMovement = pgTable(
  "modulo_insumos_movement",
  {
    id: varchar("id", { length: 255 }).primaryKey(),
    organizationId: varchar("organization_id", { length: 255 })
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    materialId: varchar("material_id", { length: 255 })
      .notNull()
      .references(() => moduloInsumosMaterial.id, { onDelete: "restrict" }),
    productionId: varchar("production_id", { length: 255 }).references(() => moduloInsumosProduction.id, { onDelete: "restrict" }),
    kind: varchar("kind", { length: 20 }).notNull(),
    quantityDelta: numeric("quantity_delta", { precision: 14, scale: 4 }).notNull(),
    note: text("note"),
    createdBy: varchar("created_by", { length: 255 }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("modulo_insumos_movement_material_idx").on(t.organizationId, t.materialId, t.createdAt),
    uniqueIndex("modulo_insumos_movement_production_material_uq")
      .on(t.organizationId, t.productionId, t.materialId)
      .where(sql`${t.productionId} IS NOT NULL`),
    check("modulo_insumos_movement_kind_check", sql`${t.kind} IN ('opening', 'adjustment', 'production')`),
  ]
);

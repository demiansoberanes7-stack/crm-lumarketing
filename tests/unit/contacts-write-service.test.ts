import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BusinessContext } from "@/lib/tenant/context";
import type { ContactRecord } from "@/modules/contacts/domain/contact-record";

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  findById: vi.fn(),
  findStage: vi.fn(),
  findByWaIdentity: vi.fn(),
  findDuplicateForCompletion: vi.fn(),
  updateFields: vi.fn(),
  setDraft: vi.fn(),
  deleteById: vi.fn(),
  insertNote: vi.fn(),
  insertAssignmentHistory: vi.fn(),
  validateMember: vi.fn(),
  createLead: vi.fn(),
  firstStage: vi.fn(),
  publishContactCreated: vi.fn(),
  audit: vi.fn(),
  upsertFicha: vi.fn(),
}));

vi.mock("@/modules/contacts/infrastructure/contact-write-repository", () => ({
  contactRepository: {
    findById: mocks.findById,
    findStage: mocks.findStage,
    insert: mocks.insert,
    findByWaIdentity: mocks.findByWaIdentity,
    findDuplicateForCompletion: mocks.findDuplicateForCompletion,
    updateFields: mocks.updateFields,
    setDraft: mocks.setDraft,
    deleteById: mocks.deleteById,
  },
  insertNote: mocks.insertNote,
  insertAssignmentHistory: mocks.insertAssignmentHistory,
}));

vi.mock("@/modules/contacts/infrastructure/contact-effects", () => ({
  contactEffects: {
    validateMember: mocks.validateMember,
    createLead: mocks.createLead,
    firstStage: mocks.firstStage,
    publishContactCreated: mocks.publishContactCreated,
    audit: mocks.audit,
    upsertFicha: mocks.upsertFicha,
  },
}));

import {
  addContactNote,
  createContact,
  deleteContact,
  serializeContact,
  updateContact,
} from "@/modules/contacts/public";

const ctx: BusinessContext = {
  organizationId: "org_1",
  userId: "user_1",
  role: "owner",
  membership: { organizationId: "org_1", role: "owner" },
  can: () => true,
};

const record = (over: Partial<ContactRecord> = {}): ContactRecord => ({
  id: "contact_1",
  organizationId: "org_1",
  channel: "whatsapp",
  waIdentity: "525512345678",
  phone: "525512345678",
  waUserId: null,
  name: "Ana",
  nameSource: "manual",
  createdBy: "user_1",
  assignedAt: null,
  assignedUserId: null,
  notes: null,
  rfc: null,
  address: null,
  birthDate: null,
  birthPlace: null,
  occupation: null,
  maritalStatus: null,
  ficha: null,
  source: null,
  email: null,
  creditType: null,
  budget: null,
  zoneOfInterest: null,
  purchaseProduct: null,
  purchaseDate: null,
  purchaseAmountCents: null,
  medium: null,
  mediumDetail: null,
  customerSince: null,
  customerStatus: null,
  isDraft: false,
  commissionRateBps: null,
  acquisitionChannelId: null,
  waMarketingOptInAt: null,
  waMarketingOptInSource: null,
  waMarketingOptInBy: null,
  archivedAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findById.mockResolvedValue(null);
  mocks.insert.mockImplementation(async (values: Record<string, unknown>) => ({
    inserted: true,
    contact: record({ id: String(values.id), name: String(values.name), phone: values.phone as string | null, waIdentity: String(values.waIdentity), isDraft: Boolean(values.isDraft) }),
  }));
  mocks.findByWaIdentity.mockResolvedValue(null);
  mocks.findDuplicateForCompletion.mockResolvedValue(null);
  mocks.firstStage.mockResolvedValue({ id: "stage_1" });
  mocks.createLead.mockResolvedValue({ id: "lead_1" });
  mocks.upsertFicha.mockResolvedValue(true);
  mocks.insertNote.mockResolvedValue("note_1");
});

describe("alta de contactos (caso de uso)", () => {
  it("guarda la identidad normalizada, crea el lead y publica el mismo webhook y auditoría", async () => {
    const result = await createContact(ctx, {
      name: " Ana ",
      phone: "52 155 1234 5678",
      notes: "  hola  ",
      assignedUserId: "user_2",
    });

    expect(result.ok).toBe(true);
    const values = mocks.insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values).toMatchObject({
      name: "Ana",
      phone: "525512345678",
      waIdentity: "525512345678",
      notes: "  hola  ",
      createdBy: "user_1",
      assignedUserId: "user_2",
    });
    const outbox = mocks.insert.mock.calls[0]?.[1] as {
      event: { type: string; organizationId: string; payload: { contactId: string } };
      aggregate: { type: string; id: string };
    };
    expect(outbox.event.type).toBe("contact.created");
    expect(outbox.event.organizationId).toBe("org_1");
    expect(outbox.aggregate).toEqual({ type: "contact", id: values.id });
    expect(mocks.insertAssignmentHistory).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "creation", assignedUserId: "user_2" })
    );
    expect(mocks.firstStage).toHaveBeenCalledWith("org_1", "prospectos");
    expect(mocks.createLead).toHaveBeenCalledWith(
      expect.objectContaining({ source: "dueno", stageId: "stage_1" })
    );
    expect(mocks.publishContactCreated).toHaveBeenCalledWith("org_1", {
      contact: { id: expect.any(String), name: "Ana", phone: "525512345678" },
      lead: { id: "lead_1" },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "contact.created", metadata: { draft: false, leadId: "lead_1" } })
    );
    // La nota se deriva del texto recibido, sin tocar el contacto crudo.
    expect(mocks.insertNote).toHaveBeenCalledWith(
      expect.objectContaining({ body: "  hola  ", source: "manual" })
    );
  });

  it("borrador: sin lead, identidad draft y auditoría draft=true", async () => {
    const result = await createContact(ctx, { phone: "", name: "", isDraft: true });

    expect(result).toMatchObject({ ok: true, draft: true, lead: null });
    const values = mocks.insert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(String(values.waIdentity)).toMatch(/^draft:/);
    expect(mocks.createLead).not.toHaveBeenCalled();
    expect(mocks.publishContactCreated).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "contact.created", metadata: { draft: true } })
    );
  });

  it("duplicado devuelve el contacto previo sin efectos", async () => {
    mocks.insert.mockResolvedValue({ inserted: false, contact: null });
    mocks.findByWaIdentity.mockResolvedValue({ id: "old", name: "Anita" });

    const result = await createContact(ctx, { name: "Ana", phone: "525512345678" });

    expect(result).toMatchObject({
      ok: false,
      code: "duplicate",
      message: "Ya existe un contacto con ese teléfono",
      contact: { id: "old", name: "Anita" },
    });
    expect(mocks.createLead).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("sin etapa deshace el contacto y mantiene el código no_stage", async () => {
    mocks.firstStage.mockResolvedValue(null);
    const result = await createContact(ctx, { name: "Ana", phone: "525512345678" });
    expect(result).toMatchObject({
      ok: false,
      code: "no_stage",
      message: "El tablero no tiene etapas abiertas donde colocar al cliente",
    });
    expect(mocks.deleteById).toHaveBeenCalledWith("org_1", expect.any(String));
  });

  it("pipeline bloqueado deshace el contacto", async () => {
    mocks.createLead.mockResolvedValue({ blocked: true });
    const result = await createContact(ctx, { name: "Ana", phone: "525512345678" });
    expect(result).toMatchObject({
      ok: false,
      code: "pipeline",
      message: "Este contacto ya está asignado a otro pipeline personalizado.",
    });
    expect(mocks.deleteById).toHaveBeenCalled();
  });
});

describe("actualización de contactos (caso de uso)", () => {
  it("not_found conserva mensaje y no toca la BD", async () => {
    const result = await updateContact(ctx, { contactId: "missing", notes: "x" });
    expect(result).toMatchObject({
      ok: false,
      code: "not_found",
      message: "Contacto no encontrado",
    });
    expect(mocks.updateFields).not.toHaveBeenCalled();
  });

  it("registra reasignación, nota derivada y changedFields saneados", async () => {
    mocks.findById.mockResolvedValue(record({ assignedUserId: "user_1", notes: "antes" }));
    const result = await updateContact(ctx, {
      contactId: "contact_1",
      notes: "después",
      assignedUserId: "user_2",
      medium: "llamada",
    });

    expect(result.ok).toBe(true);
    const set = mocks.updateFields.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(set).toMatchObject({ notes: "después", assignedUserId: "user_2", medium: "llamada" });
    expect(set.mediumDetail).toBeNull();
    const extras = mocks.updateFields.mock.calls[0]?.[3] as Record<string, unknown>;
    expect(extras.assignment).toMatchObject({ reason: "reassignment", previousUserId: "user_1" });
    expect(extras.note).toMatchObject({ body: "después" });
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "contact.updated",
        metadata: { changedFields: expect.arrayContaining(["notes", "assignedUserId", "medium"]) },
      })
    );
    const changedFields = (mocks.audit.mock.calls[0]?.[0] as { metadata: { changedFields: string[] } }).metadata.changedFields;
    expect(changedFields).not.toContain("updatedAt");
  });

  it("rechaza medio inválido sin escribir", async () => {
    mocks.findById.mockResolvedValue(record());
    const result = await updateContact(ctx, { contactId: "contact_1", medium: "humo" });
    expect(result).toMatchObject({ ok: false, code: "medium" });
    expect(mocks.updateFields).not.toHaveBeenCalled();
  });

  it("completar borrador exige teléfono y detecta duplicado por identidad", async () => {
    mocks.findById.mockResolvedValue(record({ isDraft: true, phone: null }));
    const missing = await updateContact(ctx, { contactId: "contact_1", isDraft: false });
    expect(missing).toMatchObject({ ok: false, code: "phone" });

    mocks.findDuplicateForCompletion.mockResolvedValue({ id: "otro" });
    const dup = await updateContact(ctx, {
      contactId: "contact_1",
      isDraft: false,
      phone: "5215512345678",
    });
    expect(dup).toMatchObject({ ok: false, code: "duplicate" });
  });
});

describe("borrado y notas", () => {
  it("delete registra auditoría con archivedBeforeDelete", async () => {
    mocks.findById.mockResolvedValue(record({ archivedAt: new Date() }));
    const result = await deleteContact(ctx, "contact_1");
    expect(result).toEqual({ ok: true, deleted: true });
    expect(mocks.deleteById).toHaveBeenCalledWith("org_1", "contact_1");
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "contact.deleted",
        metadata: { archivedBeforeDelete: true },
      })
    );
  });

  it("delete de un contacto ajeno no borra nada", async () => {
    const result = await deleteContact(ctx, "otro");
    expect(result).toMatchObject({ ok: false, code: "not_found" });
    expect(mocks.deleteById).not.toHaveBeenCalled();
  });

  it("addContactNote inserta y devuelve noteId; not_found si no existe", async () => {
    mocks.findById.mockResolvedValue(record());
    expect(await addContactNote(ctx, { contactId: "contact_1", body: "hola" })).toEqual({
      ok: true,
      noteId: "note_1",
    });
    expect(mocks.insertNote).toHaveBeenCalledWith(
      expect.objectContaining({ body: "hola", contactId: "contact_1", createdBy: "user_1" })
    );
    mocks.findById.mockResolvedValue(null);
    expect(await addContactNote(ctx, { contactId: "otro", body: "x" })).toMatchObject({
      ok: false,
      code: "not_found",
    });
  });
});

describe("serialización contractual", () => {
  it("conserva todos los campos y sanea medio/ficha", () => {
    const out = serializeContact(
      record({
        notes: "n",
        rfc: "RFC",
        ficha: null,
        medium: "red_social",
        mediumDetail: "instagram",
        waMarketingOptInAt: new Date("2026-02-01T00:00:00Z"),
      }),
      "Nuevo",
      "alta",
      125000,
      "Ana Asesora"
    );
    expect(out).toMatchObject({
      id: "contact_1",
      assignedUserName: "Ana Asesora",
      name: "Ana",
      phone: "525512345678",
      notes: "n",
      rfc: "RFC",
      estado: "prospecto",
      stageName: "Nuevo",
      priority: "alta",
      amountCents: 125000,
      medium: "red_social",
      mediumDetail: "instagram",
      ficha: {},
      waMarketingOptInAt: "2026-02-01T00:00:00.000Z",
      archivedAt: null,
      source: { value: "desconocida", source: "deducida" },
    });
    expect(out.purchaseDate).toBeNull();
  });

  it("descarta detalle de red cuando el medio no es red_social", () => {
    const out = serializeContact(record({ medium: "llamada", mediumDetail: "instagram" }));
    expect(out.medium).toBe("llamada");
    expect(out.mediumDetail).toBeNull();
  });
});

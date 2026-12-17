import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import type { ContactInsertValues } from "@/modules/contacts/domain/ports";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  ensureReadSchema: vi.fn(async () => {}),
  ensureOutbox: vi.fn(async () => {}),
}));

const state = {
  inserts: [] as { table: string; values: Record<string, unknown> }[],
  failOutbox: false,
  contactId: "",
};

const dispatcherState = {
  rows: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
};

function fakeDb() {
  return {
    transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      const snapshot = [...state.inserts];
      const tx = {
        insert: (table: unknown) => ({
          values: (values: Record<string, unknown>) => {
            const name = getTableName(table as never);
            if (name === "business_event_outbox" && state.failOutbox) {
              throw new Error("outbox caído");
            }
            state.inserts.push({ table: name, values });
            return {
              onConflictDoNothing: async () => {},
            };
          },
        }),
        select: () => ({
          from: (table: unknown) => ({
            where: () => ({
              limit: async () =>
                getTableName(table as never) === "contact" && state.contactId
                  ? [valuesForContact()]
                  : [],
            }),
          }),
        }),
      };
      try {
        return await callback(tx);
      } catch (error) {
        state.inserts = snapshot;
        throw error;
      }
    },
  };
}

function valuesForContact() {
  return {
    id: state.contactId,
    organizationId: "org_1",
    name: "Ana",
    phone: "525512345678",
    waIdentity: "525512345678",
  };
}

function fakeOutboxDb() {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({ limit: async () => dispatcherState.rows }),
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        dispatcherState.updates.push(values);
        return { where: async () => {} };
      },
    }),
  };
}

function outboxRow(payload: Record<string, unknown>) {
  return {
    id: "obx_1",
    organizationId: "org_1",
    eventId: "evt_1",
    type: "contact.created",
    version: 1,
    source: "user",
    correlationId: "corr_1",
    occurredAt: new Date("2026-12-16T00:00:00.000Z"),
    aggregateType: "contact",
    aggregateId: "contact_1",
    payload,
    status: "pending",
    attempts: 0,
  };
}

vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));
vi.mock("@/server/read-schema", () => ({ ensureReadSchema: mocks.ensureReadSchema }));
vi.mock("@/lib/events/business", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/events/business")>()),
  ensureBusinessEventOutboxSchema: mocks.ensureOutbox,
}));

import { contactRepository } from "@/modules/contacts/infrastructure/contact-write-repository";
import {
  createBusinessEvent,
  publishPendingOutboxEvents,
  retryDelayMs,
  toOutboxValues,
} from "@/lib/events/business";

const baseValues: ContactInsertValues = {
  id: "contact_1",
  organizationId: "org_1",
  name: "Ana",
  assignedUserId: null,
  assignedAt: null,
  createdBy: "user_1",
  phone: "525512345678",
  waIdentity: "525512345678",
  notes: null,
  source: null,
  email: null,
  creditType: null,
  budget: null,
  zoneOfInterest: null,
  medium: null,
  mediumDetail: null,
  customerSince: null,
  customerStatus: null,
  isDraft: false,
};

const event = createBusinessEvent({
  type: "contact.created",
  organizationId: "org_1",
  source: "user",
  eventId: "evt_1",
  occurredAt: "2026-12-16T00:00:00.000Z",
  correlationId: "corr_1",
  payload: { contactId: "contact_1", name: "Ana" },
});

beforeEach(() => {
  state.inserts = [];
  state.failOutbox = false;
  state.contactId = "contact_1";
  dispatcherState.rows = [];
  dispatcherState.updates = [];
  mocks.getDb.mockReturnValue(fakeDb());
});

describe("outbox transaccional en alta de contactos", () => {
  it("escribe contacto y evento en la misma transacción", async () => {
    const result = await contactRepository.insert(baseValues, {
      event,
      aggregate: { type: "contact", id: "contact_1" },
    });

    expect(result.inserted).toBe(true);
    expect(state.inserts.map((row) => row.table)).toEqual([
      "contact",
      "business_event_outbox",
    ]);
    expect(state.inserts[1]?.values).toMatchObject({
      eventId: "evt_1",
      type: "contact.created",
      version: 1,
      organizationId: "org_1",
      aggregateType: "contact",
      aggregateId: "contact_1",
      status: "pending",
    });
  });

  it("si falla el outbox se revierte la inserción del contacto", async () => {
    state.failOutbox = true;
    await expect(contactRepository.insert(baseValues, {
      event,
      aggregate: { type: "contact", id: "contact_1" },
    })).rejects.toThrow("outbox caído");
    expect(state.inserts).toEqual([]);
  });

  it("no encola nada cuando el contacto es duplicado", async () => {
    state.contactId = "";
    const result = await contactRepository.insert(baseValues, {
      event,
      aggregate: { type: "contact", id: "contact_1" },
    });
    expect(result.inserted).toBe(false);
    expect(state.inserts.map((row) => row.table)).toEqual(["contact"]);
  });
});

describe("recuperación de errores del outbox", () => {
  it("convierte el evento validado en fila pendiente", () => {
    expect(toOutboxValues(event, { type: "contact", id: "contact_1" })).toMatchObject({
      eventId: "evt_1",
      status: "pending",
      attempts: 0,
      correlationId: "corr_1",
    });
  });

  it("aplica backoff acotado por intento fallido", () => {
    expect(retryDelayMs(0)).toBe(1000);
    expect(retryDelayMs(1)).toBe(1000);
    expect(retryDelayMs(2)).toBe(2000);
    expect(retryDelayMs(20)).toBe(60000);
  });

  it("marca como fallido y reprograma un evento con payload inválido", async () => {
    dispatcherState.rows = [outboxRow({})];
    mocks.getDb.mockReturnValue(fakeOutboxDb());

    const result = await publishPendingOutboxEvents();

    expect(result).toEqual({ published: 0, failed: 1 });
    expect(dispatcherState.updates[0]).toMatchObject({ status: "failed", attempts: 1 });
    expect(dispatcherState.updates[0]?.nextAttemptAt).toBeInstanceOf(Date);
  });

  it("marca como publicado un evento recuperado en el siguiente intento", async () => {
    dispatcherState.rows = [outboxRow({ contactId: "contact_1", name: "Ana" })];
    mocks.getDb.mockReturnValue(fakeOutboxDb());

    const result = await publishPendingOutboxEvents();

    expect(result).toEqual({ published: 1, failed: 0 });
    expect(dispatcherState.updates[0]).toMatchObject({ status: "published", lastError: null });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect, QueryBuilder } from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { INMOBILIARIO_STAGES } from "@/lib/pipeline-inmobiliario/stages";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  requireSession: vi.fn(),
  recordDiagnostic: vi.fn(),
  updateLead: vi.fn(),
  emitLeadFieldChanges: vi.fn(),
  notifyConversationUpdated: vi.fn(),
  moveLeadToStage: vi.fn(),
  dispatchLeadMovedEffects: vi.fn(),
  recordLeadCreated: vi.fn(),
  publishWebhook: vi.fn(),
  onLeadCreated: vi.fn(),
  createVisita: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: class extends Error {},
}));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));
vi.mock("@/server/leads/service", () => ({
  updateLead: mocks.updateLead,
  emitLeadFieldChanges: mocks.emitLeadFieldChanges,
  notifyConversationUpdated: mocks.notifyConversationUpdated,
}));
vi.mock("@/server/leads/stage-history", () => ({
  moveLeadToStage: mocks.moveLeadToStage,
  recordLeadCreated: mocks.recordLeadCreated,
  dispatchLeadMovedEffects: mocks.dispatchLeadMovedEffects,
}));
vi.mock("@/server/webhooks/dispatcher", () => ({ publishWebhook: mocks.publishWebhook }));
vi.mock("@/server/automation-events", () => ({ onLeadCreated: mocks.onLeadCreated }));
vi.mock("@/server/visitas/service", () => ({
  createVisita: mocks.createVisita,
  VisitaError: class VisitaError extends Error {
    constructor(public code: string, message: string) {
      super(message);
    }
  },
}));

import { schema } from "@/lib/db";
import { GET as getContacts } from "@/app/api/contacts/route";
import { GET as getNotes, POST as postNote } from "@/app/api/contacts/[id]/notes/route";
import { createLeadForContact, LeadCreationError } from "@/server/inbox/lead-activity";
import {
  asignarLead,
  avanzarLead,
  bookingVisita,
  getInmobiliarioBoard,
  getLeadDetail,
  updateLeadFromPipeline,
  validatePipelineCreation,
} from "@/server/pipeline-inmobiliario/service";
import {
  canAccessContact,
  getCurrentAssignment,
  resolveAssignmentTarget,
} from "@/server/pipeline-inmobiliario/access";

type CapturedQuery = { table: string; sql: string; params: unknown[] };
type InsertRecord = { table: string; values: Record<string, unknown>; transactionDepth: number };
type FakeQueryChain = Record<string, unknown>;
type RealQueryBuilder = {
  from: (table: unknown) => RealQueryBuilder;
  innerJoin: (table: unknown, condition: unknown) => RealQueryBuilder;
  leftJoin: (table: unknown, condition: unknown) => RealQueryBuilder;
  where: (condition: unknown) => RealQueryBuilder;
  orderBy: (...order: SQL[]) => RealQueryBuilder;
  limit: (limit: number) => RealQueryBuilder;
  for: (lock: string, options?: { of?: unknown; skipLocked?: boolean }) => RealQueryBuilder;
  as: (alias: string) => unknown;
  getSQL: () => SQL;
};
type FakeInsertChain = {
  returning: () => Promise<unknown[]>;
  then: (resolve: (value: unknown[]) => unknown) => Promise<unknown>;
};
type FakeDb = {
  select: () => FakeQueryChain;
  insert: (table: unknown) => { values: (values: Record<string, unknown>) => FakeInsertChain };
  update: () => unknown;
  delete: () => unknown;
  execute: () => Promise<undefined>;
  transaction: (work: (tx: FakeDb) => Promise<unknown>) => Promise<unknown>;
};

const state = {
  selectQueue: [] as unknown[],
  insertReturnQueue: [] as unknown[][],
  insertErrors: [] as unknown[],
  queries: [] as CapturedQuery[],
  joins: [] as CapturedQuery[],
  orderBys: [] as SQL[][],
  inserts: [] as InsertRecord[],
  transactionCount: 0,
  transactionDepth: 0,
};

function makeDb(): FakeDb {
  return {
    select: (fields?: Record<string, unknown>) => {
      // El builder real sólo materializa subconsultas/as alias. La ejecución
      // sigue interceptada para no tocar una base de datos.
      let qb = new QueryBuilder().select(fields as never) as unknown as RealQueryBuilder;
      const chain: FakeQueryChain = {};
      chain.from = vi.fn((table: unknown) => {
        chain.table = getTableName(table as never);
        qb = qb.from(table);
        return chain;
      });
      chain.innerJoin = vi.fn((table: unknown, condition: unknown) => {
        qb = qb.innerJoin(table, condition);
        return chain;
      });
      chain.leftJoin = vi.fn((table: unknown, condition: unknown) => {
        qb = qb.leftJoin(table, condition);
        return chain;
      });
      chain.as = vi.fn((alias: string) => qb.as(alias));
      chain.where = vi.fn((condition: unknown) => {
        qb = qb.where(condition);
        return chain;
      });
      chain.orderBy = vi.fn((...order: SQL[]) => {
        qb = qb.orderBy(...order);
        state.orderBys.push(order);
        return chain;
      });
      chain.limit = vi.fn((limit: number) => {
        qb = qb.limit(limit);
        return chain;
      });
      chain.for = vi.fn((lock: string, options?: { of?: unknown; skipLocked?: boolean }) => {
        qb = qb.for(lock, options as never);
        return chain;
      });
      chain.getSQL = () => qb.getSQL();
      // Las subconsultas se construyen pero no se ejecutan. Consumir la cola
      // aquí, y no en select(), evita que latestAssignments robe el resultado
      // de la consulta principal cuando se usa como JOIN derivado.
      chain.then = (
        resolve: (value: unknown[]) => unknown,
        reject?: (reason: unknown) => unknown
      ) => {
        const query = new PgDialect().sqlToQuery(qb.getSQL());
        state.queries.push({
          table: typeof chain.table === "string" ? chain.table : "",
          sql: query.sql,
          params: query.params,
        });
        const result = state.selectQueue.shift() ?? [];
        let rows = Array.isArray(result) ? result : [result];
        const first = rows[0] as { lead?: { id?: string; archivedAt?: unknown } } | undefined;
        if (
          query.sql.includes("for update")
          && !query.sql.includes("join")
          && first?.lead
        ) {
          // La implementación bloquea el lead y luego lee el JOIN en otra
          // sentencia. Reutilizamos la fila enlazada para esa segunda lectura.
          state.selectQueue.unshift(result);
          rows = [{ id: first.lead.id, archivedAt: first.lead.archivedAt }];
        }
        return Promise.resolve(rows).then(resolve, reject);
      };
      return chain;
    },
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        state.inserts.push({
          table: getTableName(table as never),
          values,
          transactionDepth: state.transactionDepth,
        });
        return {
          returning: async () => {
            const error = state.insertErrors.shift();
            if (error) throw error;
            return state.insertReturnQueue.shift() ?? [];
          },
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
        };
      },
    }),
    update: () => ({ set: () => ({ where: async () => [] }) }),
    delete: () => ({ where: async () => [] }),
    execute: vi.fn(async () => undefined),
    transaction: async (work: (tx: FakeDb) => Promise<unknown>) => {
      state.transactionCount += 1;
      state.transactionDepth += 1;
      try {
        return await work(db);
      } finally {
        state.transactionDepth -= 1;
      }
    },
  };
}

let db: ReturnType<typeof makeDb>;

function stage(key: string, pipelineKey = "inmobiliario") {
  const definition = INMOBILIARIO_STAGES.find((item) => item.key === key);
  return {
    id: `stage_${key}`,
    organizationId: "org_1",
    name: definition?.name ?? key,
    kind: definition?.kind ?? "open",
    position: definition?.position ?? 50,
    pipelineKey,
    stageKey: key,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  };
}

function accessibleRow(key = "nuevo") {
  const current = stage(key);
  return {
    lead: {
      id: "lead_1",
      organizationId: "org_1",
      contactId: "contact_1",
      stageId: current.id,
      propertyId: "property_1",
      position: 0,
      amountCents: 100000,
      currency: "MXN",
      priority: "alta",
      lastActivityAt: new Date("2026-01-02T00:00:00.000Z"),
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      archivedAt: null,
    },
    stage: current,
    contact: {
      id: "contact_1",
      organizationId: "org_1",
      name: "Ana",
      phone: "5215512345678",
      email: "ana@example.com",
      channel: "whatsapp",
    },
  };
}

const advisorSession = { userId: "advisor_1", organizationId: "org_1", role: "member" };
const adminSession = { userId: "admin_1", organizationId: "org_1", role: "administrador" };

beforeEach(() => {
  vi.resetAllMocks();
  state.selectQueue = [];
  state.insertReturnQueue = [];
  state.insertErrors = [];
  state.queries = [];
  state.orderBys = [];
  state.inserts = [];
  state.transactionCount = 0;
  state.transactionDepth = 0;
  db = makeDb();
  mocks.getDb.mockReturnValue(db);
  mocks.requireSession.mockResolvedValue(adminSession);
  mocks.updateLead.mockResolvedValue({ ok: true, lead: { id: "lead_1" }, changed: false });
  mocks.emitLeadFieldChanges.mockReturnValue(undefined);
  mocks.notifyConversationUpdated.mockResolvedValue(undefined);
  mocks.moveLeadToStage.mockResolvedValue({ ok: true, lead: { id: "lead_1" }, changed: true });
  mocks.recordLeadCreated.mockResolvedValue(undefined);
  mocks.publishWebhook.mockResolvedValue(undefined);
  mocks.onLeadCreated.mockResolvedValue(undefined);
});

describe("board inmobiliario: pipeline y ownership", () => {
  it("filtra por pipeline y última asignación del asesor, con orden monotónico", async () => {
    const stages = INMOBILIARIO_STAGES.map((item) => stage(item.key));
    state.selectQueue.push(stages, stages, [{
      lead: accessibleRow().lead,
      contact: accessibleRow().contact,
      stage: stages[0],
      advisorUserId: "advisor_1",
      advisorName: "Asesora Uno",
      conversationId: null,
      conversationChannel: null,
    }]);

    const board = await getInmobiliarioBoard(advisorSession);

    expect(board.leads).toHaveLength(1);
    expect(board.leads[0]).toMatchObject({
      stageKey: "nuevo",
      stageName: "Nuevo",
      propertyId: "property_1",
      advisorUserId: "advisor_1",
      contact: { email: "ana@example.com" },
    });
    const query = state.queries.at(-1)!;
    expect(query.sql).toContain('"pipeline_stage"."pipeline_key"');
    expect(query.sql).toContain("row_number()");
    expect(query.sql).toContain('"current_lead_assignment"."assigned_user_id"');
    expect(query.params).toContain("inmobiliario");
    expect(query.params).toContain("advisor_1");
    expect(query.sql).toContain('order by "sequence" desc, "id" desc');
  });

  it("admin ve leads sin asignar y no recibe filtro de asesor", async () => {
    const stages = INMOBILIARIO_STAGES.map((item) => stage(item.key));
    state.selectQueue.push(stages, stages, [{
      lead: accessibleRow().lead,
      contact: accessibleRow().contact,
      stage: stages[0],
      advisorUserId: null,
      advisorName: null,
      conversationId: null,
      conversationChannel: null,
    }]);

    const board = await getInmobiliarioBoard(adminSession);

    expect(board.leads[0]?.advisorUserId).toBeNull();
    expect(state.queries.at(-1)?.sql).not.toContain('"current_lead_assignment"."assigned_user_id" =');
  });

  it("la consulta de asignación actual ordena por la secuencia monotónica", async () => {
    state.selectQueue.push([{ id: "lae_z", assignedUserId: "advisor_1" }]);
    await getCurrentAssignment("org_1", "lead_1");
    const order = new PgDialect().sqlToQuery(sql.join(state.orderBys[0]!, sql`, `));
    expect(order.sql).toContain('"lead_asignacion_evento"."sequence" desc');
    expect(order.sql).toContain('"lead_asignacion_evento"."id" desc');
  });
});

describe("cross-tenant y defaults de creación", () => {
  it("rechaza una etapa de otro tenant o pipeline", async () => {
    const stages = INMOBILIARIO_STAGES.map((item) => stage(item.key));
    state.selectQueue.push(stages, stages, []);
    await expect(validatePipelineCreation({
      organizationId: "org_1",
      stageId: "stage_ajena",
      pipelineKey: "inmobiliario",
    })).rejects.toMatchObject({ status: 422, code: "invalid_stage" });
    expect(state.queries.at(-1)?.params).toEqual(expect.arrayContaining(["org_1", "stage_ajena"]));
  });

  it("rechaza una propiedad cross-tenant antes de insertar el lead", async () => {
    state.selectQueue.push([]);
    await expect(validatePipelineCreation({
      organizationId: "org_1",
      propertyId: "property_ajena",
    })).rejects.toMatchObject({ status: 422, code: "invalid_property" });
    expect(state.queries[0]?.params).toEqual(expect.arrayContaining(["org_1", "property_ajena"]));
    expect(state.inserts).toHaveLength(0);
  });

  it("no da acceso a un contacto de otro tenant", async () => {
    state.selectQueue.push([]);
    await expect(canAccessContact(advisorSession, "contact_ajeno")).resolves.toBe(false);
    const contactQuery = state.queries.find((query) => query.table === "contact");
    expect(contactQuery?.params).toContain("org_1");
    expect(contactQuery?.sql).toContain('"contact"."organization_id"');
  });

  it("lead y asignación inicial se insertan en la misma transacción", async () => {
    state.selectQueue.push(
      [{ id: "contact_1" }],
      [stage("nuevo")],
      [{ id: "property_1" }],
      [{ userId: "advisor_1" }],
      [{ max: -1 }],
      []
    );
    state.insertReturnQueue.push([{ id: "lead_new", stageId: "stage_nuevo" }]);

    await expect(createLeadForContact({
      organizationId: "org_1",
      contactId: "contact_1",
      stageId: "stage_nuevo",
      pipelineKey: "inmobiliario",
      propertyId: "property_1",
      assignedUserId: "advisor_1",
      assignedByUserId: "admin_1",
      actorUserId: "admin_1",
    })).resolves.toEqual({ id: "lead_new", stageId: "stage_nuevo", reused: false });

    expect(state.transactionCount).toBe(1);
    expect(state.inserts.map((entry) => entry.table)).toEqual(["lead", "lead_asignacion_evento"]);
    expect(state.inserts.every((entry) => entry.transactionDepth === 1)).toBe(true);
    expect(state.inserts[0]?.values.propertyId).toBe("property_1");
    expect(state.inserts[1]?.values).toMatchObject({
      leadId: "lead_new",
      assignedUserId: "advisor_1",
      assignedByUserId: "admin_1",
    });
  });

  it("no crea el lead si el asesor no es miembro real de la org", async () => {
    state.selectQueue.push(
      [{ id: "contact_1" }],
      [stage("nuevo")],
      [{ id: "property_1" }],
      []
    );
    await expect(createLeadForContact({
      organizationId: "org_1",
      contactId: "contact_1",
      stageId: "stage_nuevo",
      propertyId: "property_1",
      assignedUserId: "fantasma",
    })).rejects.toBeInstanceOf(LeadCreationError);
    expect(state.inserts).toHaveLength(0);
  });
});

describe("transiciones inmobiliarias", () => {
  it("rechaza saltar etapas", async () => {
    state.selectQueue.push(accessibleRow("nuevo"), stage("visita_agendada"));
    await expect(updateLeadFromPipeline({
      session: adminSession,
      leadId: "lead_1",
      stageId: "stage_visita_agendada",
    })).rejects.toMatchObject({ status: 422, code: "invalid_transition" });
    expect(mocks.updateLead).not.toHaveBeenCalled();
  });

  it("las etapas terminales son inmutables", async () => {
    state.selectQueue.push(accessibleRow("cerrado_ganado"), stage("perdido"));
    await expect(updateLeadFromPipeline({
      session: adminSession,
      leadId: "lead_1",
      stageId: "stage_perdido",
      lossReason: "precio",
    })).rejects.toMatchObject({ status: 409, code: "terminal_stage" });
    expect(mocks.updateLead).not.toHaveBeenCalled();
  });

  it("perder exige lossReason", async () => {
    state.selectQueue.push(accessibleRow("nuevo"), stage("perdido"));
    await expect(updateLeadFromPipeline({
      session: adminSession,
      leadId: "lead_1",
      stageId: "stage_perdido",
    })).rejects.toMatchObject({ status: 422, code: "loss_reason_required" });
  });

  it("un asesor no puede retroceder; un admin sí", async () => {
    state.selectQueue.push(
      accessibleRow("contactado"),
      { assignedUserId: "advisor_1" },
      stage("nuevo")
    );
    await expect(updateLeadFromPipeline({
      session: advisorSession,
      leadId: "lead_1",
      stageId: "stage_nuevo",
    })).rejects.toMatchObject({ status: 403, code: "admin_only" });

    state.selectQueue.push(accessibleRow("contactado"), stage("nuevo"));
    await expect(updateLeadFromPipeline({
      session: adminSession,
      leadId: "lead_1",
      stageId: "stage_nuevo",
    })).resolves.toMatchObject({ ok: true });
    expect(mocks.updateLead).toHaveBeenCalled();
  });

  it("no permite stages de otro pipeline y conserva transición general arbitraria", async () => {
    state.selectQueue.push(accessibleRow("nuevo"), stage("custom", "general"));
    await expect(updateLeadFromPipeline({
      session: adminSession,
      leadId: "lead_1",
      stageId: "stage_custom",
    })).rejects.toMatchObject({ code: "invalid_stage" });

    const general = accessibleRow("nuevo");
    general.stage = stage("legacy", "general");
    state.selectQueue.push(general, stage("otro", "general"));
    await expect(updateLeadFromPipeline({
      session: adminSession,
      leadId: "lead_1",
      stageId: "stage_otro",
    })).resolves.toMatchObject({ ok: true });
  });

  it("avanzar serializa ownership y publica efectos sólo tras el commit", async () => {
    state.selectQueue.push(
      accessibleRow("nuevo"),
      [{ assignedUserId: "advisor_1" }],
      stage("contactado")
    );
    const moved = {
      ok: true,
      lead: accessibleRow("contactado").lead,
      changed: true,
      fromStageId: "stage_nuevo",
      fromStageName: "Nuevo",
      toStageId: "stage_contactado",
      toStageName: "Contactado",
      toStageKind: "open",
      movedArchivedLead: false,
    };
    mocks.moveLeadToStage.mockResolvedValue(moved);
    mocks.dispatchLeadMovedEffects.mockImplementation(() => {
      expect(state.transactionDepth).toBe(0);
    });

    await expect(avanzarLead({
      session: advisorSession,
      leadId: "lead_1",
      toStageKey: "contactado",
    })).resolves.toEqual(moved);

    expect(state.transactionCount).toBe(1);
    expect(state.queries[0]?.sql).toContain("for update");
    expect(state.queries[0]?.sql).not.toContain("join");
    expect(state.queries[1]?.sql).toContain("join");
    expect(mocks.moveLeadToStage).toHaveBeenCalledWith(expect.objectContaining({
      expectedStageId: "stage_nuevo",
      deferSideEffects: true,
    }));
    expect(mocks.dispatchLeadMovedEffects).toHaveBeenCalledOnce();
  });

  it("avanzar no autoriza con una asignación leída fuera del lock", async () => {
    state.selectQueue.push(
      accessibleRow("nuevo"),
      [{ assignedUserId: "advisor_2" }],
      stage("contactado")
    );

    await expect(avanzarLead({
      session: advisorSession,
      leadId: "lead_1",
      toStageKey: "contactado",
    })).rejects.toMatchObject({ status: 403, code: "forbidden" });

    expect(state.queries[0]?.sql).toContain("for update");
    expect(mocks.moveLeadToStage).not.toHaveBeenCalled();
    expect(mocks.dispatchLeadMovedEffects).not.toHaveBeenCalled();
  });

  it("monto y prioridad sin stageId siguen permitidos al dueño", async () => {
    state.selectQueue.push(
      accessibleRow("nuevo"),
      { assignedUserId: "advisor_1" }
    );
    await updateLeadFromPipeline({
      session: advisorSession,
      leadId: "lead_1",
      amountCents: 250000,
      priority: "media",
    });
    expect(mocks.updateLead).toHaveBeenCalledWith(expect.objectContaining({
      amountCents: 250000,
      priority: "media",
      stageId: undefined,
    }));
  });
});

describe("booking heredado de visitas", () => {
  it("usa el lead anidado y conserva propiedad, prospecto y asignación reales", async () => {
    const row = accessibleRow();
    state.selectQueue.push([row], [{ assignedUserId: "advisor_1" }]);
    mocks.createVisita.mockResolvedValue({ id: "visit_1", bookingId: "booking_1" });
    const scheduledAt = "2026-12-01T16:00:00.000Z";

    await expect(bookingVisita({
      session: adminSession,
      leadId: "lead_1",
      scheduledAt,
      durationMinutes: 60,
      notes: "Visita heredada",
    })).resolves.toMatchObject({
      ok: true,
      id: "visit_1",
      bookingId: "booking_1",
      booking: { id: "booking_1" },
    });

    expect(mocks.createVisita).toHaveBeenCalledWith(
      "org_1",
      { userId: "admin_1", role: "administrador" },
      {
        propertyId: "property_1",
        leadId: "lead_1",
        advisorUserId: "advisor_1",
        kind: "visita",
        scheduledAt: new Date(scheduledAt),
        durationMinutes: 60,
        notes: "Visita heredada",
      }
    );
  });

  it("no crea una reserva si el lead no tiene propiedad", async () => {
    const current = accessibleRow();
    const row = { ...current, lead: { ...current.lead, propertyId: null } };
    state.selectQueue.push([row]);

    await expect(bookingVisita({
      session: adminSession,
      leadId: "lead_1",
      scheduledAt: "2026-12-01T16:00:00.000Z",
    })).rejects.toMatchObject({ status: 422, code: "property_required" });
    expect(mocks.createVisita).not.toHaveBeenCalled();
  });
});

describe("asignación: membership, ownership y evento persistido", () => {
  it("admin puede asignar a cualquier miembro real y persiste el evento", async () => {
    state.selectQueue.push([{ lead: accessibleRow().lead, stage: stage("nuevo") }], [{ userId: "advisor_2" }]);
    const event = { id: "lae_1", assignedUserId: "advisor_2" };
    state.insertReturnQueue.push([event]);

    await expect(asignarLead({
      session: adminSession,
      leadId: "lead_1",
      userId: "advisor_2",
    })).resolves.toMatchObject({ ok: true, userId: "advisor_2", assignment: event });
    expect(state.inserts[0]).toMatchObject({
      table: "lead_asignacion_evento",
      values: { organizationId: "org_1", leadId: "lead_1", assignedUserId: "advisor_2" },
      transactionDepth: 1,
    });
  });

  it("rechaza miembros inexistentes sin simular éxito", async () => {
    state.selectQueue.push([{ lead: accessibleRow().lead, stage: stage("nuevo") }], []);
    await expect(asignarLead({
      session: adminSession,
      leadId: "lead_1",
      userId: "fantasma",
    })).rejects.toMatchObject({ status: 422, code: "member_not_found" });
    expect(state.inserts).toHaveLength(0);
  });

  it("asesor sólo autoasigna un lead cuya última asignación ya es suya", async () => {
    state.selectQueue.push(
      [{ lead: accessibleRow().lead, stage: stage("nuevo") }],
      [{ assignedUserId: "advisor_2" }]
    );
    await expect(asignarLead({
      session: advisorSession,
      leadId: "lead_1",
      userId: "advisor_1",
    })).rejects.toMatchObject({ status: 403, code: "forbidden" });
    expect(state.inserts).toHaveLength(0);
  });

  it("un fallo al insertar el evento devuelve error, nunca ok", async () => {
    state.selectQueue.push(
      [{ lead: accessibleRow().lead, stage: stage("nuevo") }],
      [{ assignedUserId: "advisor_1" }],
      [{ userId: "advisor_1" }]
    );
    state.insertErrors.push(new Error("db assignment failure"));
    await expect(asignarLead({
      session: advisorSession,
      leadId: "lead_1",
      userId: "advisor_1",
    })).rejects.toThrow("db assignment failure");
  });

  it("resuelve owner/admin/administrador como admin y valida membership", async () => {
    state.selectQueue.push([{ userId: "advisor_2" }]);
    await expect(resolveAssignmentTarget({
      session: { ...adminSession, role: "owner" },
      requestedUserId: "advisor_2",
    })).resolves.toEqual({ ok: true, userId: "advisor_2" });
    state.selectQueue.push([]);
    await expect(resolveAssignmentTarget({
      session: advisorSession,
      requestedUserId: "advisor_2",
    })).resolves.toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("detalle, notas y contactos", () => {
  it("detalle devuelve contacto, advisor actual, notas con autor, historial y pérdida reales", async () => {
    const row = accessibleRow("perdido");
    state.selectQueue.push(
      [row],
      { pipelineKey: "inmobiliario" },
      [{ id: "lae_1", assignedUserId: "advisor_1" }],
      [{ id: "lae_1", assignedUserId: "advisor_1" }],
      [],
      [{ id: "note_1", body: "Llamar", source: "manual", createdBy: "advisor_1", createdAt: new Date("2026-01-03"), author: "Asesora Uno" }],
      [{ id: "history_1", fromStageName: "Nuevo", toStageName: "Perdido", occurredAt: new Date("2026-01-03"), createdAt: new Date("2026-01-03") }],
      [{ lossReason: "precio", lossNote: "Fuera de rango" }],
      [{ id: "advisor_1", name: "Asesora Uno" }]
    );

    const detail = await getLeadDetail(advisorSession, "lead_1");

    expect(detail.contact.email).toBe("ana@example.com");
    expect(detail.advisor).toEqual({ id: "advisor_1", name: "Asesora Uno" });
    expect(detail.notes[0]).toMatchObject({ author: "Asesora Uno", createdAt: "2026-01-03T00:00:00.000Z" });
    expect(detail.history[0]?.toStageName).toBe("Perdido");
    expect(detail).toMatchObject({ propertyId: "property_1", lossReason: "precio", lossNote: "Fuera de rango" });
  });

  it("listado de contactos aplica EXISTS por última asignación antes del límite", async () => {
    mocks.requireSession.mockResolvedValue(advisorSession);
    state.selectQueue.push([], []);
    const response = await getContacts(new Request("http://local/api/contacts"));
    expect(response.status).toBe(200);
    const contactQuery = state.queries.find((query) => query.table === "contact");
    expect(contactQuery?.sql).toContain("exists");
    expect(contactQuery?.sql).toContain("row_number()");
    expect(contactQuery?.sql).toContain("limit");
    expect(contactQuery?.params).toContain("advisor_1");
  });

  it("POST notes valida body, ownership y usa addContactNote con el actor", async () => {
    mocks.requireSession.mockResolvedValue(advisorSession);
    state.selectQueue.push([{ id: "contact_1" }], [accessibleRow().contact]);
    const response = await postNote(
      new Request("http://local/api/contacts/contact_1/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: "  Seguimiento mañana  " }),
      }),
      { params: Promise.resolve({ id: "contact_1" }) }
    );
    expect(response.status).toBe(201);
    expect(state.inserts[0]).toMatchObject({
      table: "contact_note",
      values: { contactId: "contact_1", body: "Seguimiento mañana", createdBy: "advisor_1", source: "manual" },
    });
  });

  it("rechaza notas vacías o de más de 4000 caracteres", async () => {
    mocks.requireSession.mockResolvedValue(advisorSession);
    for (const body of ["", "x".repeat(4001)]) {
      const response = await postNote(
        new Request("http://local/api/contacts/contact_1/notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body }),
        }),
        { params: Promise.resolve({ id: "contact_1" }) }
      );
      expect(response.status).toBe(422);
    }
    expect(state.queries).toHaveLength(0);
    expect(state.inserts).toHaveLength(0);
  });

  it("notas de un contacto no asignado son 404 y no insertan", async () => {
    mocks.requireSession.mockResolvedValue(advisorSession);
    state.selectQueue.push([]);
    const response = await postNote(
      new Request("http://local/api/contacts/contact_1/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: "Nota" }),
      }),
      { params: Promise.resolve({ id: "contact_1" }) }
    );
    expect(response.status).toBe(404);
    expect(state.inserts).toHaveLength(0);
  });

  it("GET notes incluye autor y exige ownership", async () => {
    mocks.requireSession.mockResolvedValue(advisorSession);
    state.selectQueue.push(
      [{ id: "contact_1" }],
      [{ id: "note_1", body: "Nota", source: "manual", createdBy: "advisor_1", createdAt: new Date("2026-01-03"), author: "Asesora Uno" }]
    );
    const response = await getNotes(
      new Request("http://local/api/contacts/contact_1/notes"),
      { params: Promise.resolve({ id: "contact_1" }) }
    );
    await expect(response.json()).resolves.toMatchObject({
      notes: [{ author: "Asesora Uno", createdAt: "2026-01-03T00:00:00.000Z" }],
    });
  });
});

describe("migración aditiva 0103", () => {
  it("agrega columnas nullable, FK compuesta y journal idx 103 sin assigned_user_id", () => {
    const root = path.resolve(import.meta.dirname, "..", "..");
    const migration = readFileSync(path.join(root, "drizzle/0103_pipeline_comercial_real.sql"), "utf8");
    const journal = JSON.parse(readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8")) as {
      entries: { idx: number; tag: string }[];
    };
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "email" varchar(255)');
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "property_id" varchar(255)');
    expect(migration).toContain('FOREIGN KEY ("organization_id", "property_id")');
    expect(migration).not.toContain("assigned_user_id");
    expect(journal.entries.find((entry) => entry.idx === 103)).toMatchObject({
      idx: 103,
      tag: "0103_pipeline_comercial_real",
    });
    expect(schema.lead.propertyId).toBeDefined();
    expect(schema.contact.email).toBeDefined();
  });

  it("0104 agrega una secuencia monotónica para el propietario actual", () => {
    const root = path.resolve(import.meta.dirname, "..", "..");
    const migration = readFileSync(path.join(root, "drizzle/0104_assignment_sequence.sql"), "utf8");
    const journal = JSON.parse(readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8")) as {
      entries: { idx: number; tag: string }[];
    };
    expect(migration).toContain('CREATE SEQUENCE IF NOT EXISTS "lead_asignacion_evento_seq"');
    expect(migration).toContain('ALTER COLUMN "sequence" SET NOT NULL');
    expect(migration).toContain("nextval('lead_asignacion_evento_seq')");
    expect(journal.entries.find((entry) => entry.idx === 104)).toMatchObject({
      idx: 104,
      tag: "0104_assignment_sequence",
    });
    expect(schema.leadAsignacionEvento.sequence).toBeDefined();
  });
});

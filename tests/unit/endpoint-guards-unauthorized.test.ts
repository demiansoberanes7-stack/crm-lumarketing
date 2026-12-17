import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

/** Acceso no autorizado en los tres dominios revisados. */

const mocks = vi.hoisted(() => ({
  UnauthorizedError: class extends Error {},
  requireSession: vi.fn(),
  getDb: vi.fn(),
  recordDiagnostic: vi.fn(),
  listConversations: vi.fn(),
  getConversation: vi.fn(),
  getContactById: vi.fn(),
  getVisiblePipeline: vi.fn(),
  listPipelineStages: vi.fn(),
  ensureReadSchema: vi.fn(),
  publish: vi.fn(),
  disabledChannelsFor: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: mocks.requireSession,
  UnauthorizedError: mocks.UnauthorizedError,
}));
vi.mock("@/server/diagnostics/logger", () => ({ recordDiagnostic: mocks.recordDiagnostic }));
vi.mock("@/server/inbox/queries", () => ({
  listConversations: mocks.listConversations,
  getConversation: mocks.getConversation,
  listMessages: vi.fn(),
  updateConversation: vi.fn(),
  serializeConversation: vi.fn(),
}));
vi.mock("@/server/inbox/send", () => ({
  sendText: vi.fn(),
  sendStructured: vi.fn(),
  SendError: class extends Error {},
}));
vi.mock("@/server/contacts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/contacts")>()),
  getContactById: mocks.getContactById,
}));
vi.mock("@/server/pipelines", () => ({
  getVisiblePipeline: mocks.getVisiblePipeline,
  listVisiblePipelines: vi.fn(),
  createUserPipeline: vi.fn(),
  archiveUserPipeline: vi.fn(),
}));
vi.mock("@/server/leads/pipeline", () => ({
  listPipelineStages: mocks.listPipelineStages,
  firstPipelineStage: vi.fn(),
  leadPipeline: vi.fn(),
}));
vi.mock("@/server/leads/pipeline-schema", () => ({ ensurePipelineSchema: vi.fn() }));
vi.mock("@/server/read-schema", () => ({ ensureReadSchema: mocks.ensureReadSchema }));
vi.mock("@/server/events/bus", () => ({ publish: mocks.publish }));
vi.mock("@/server/ai/channel-policy", () => ({ disabledChannelsFor: mocks.disabledChannelsFor }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: mocks.getDb,
}));

import { GET as contactsGET } from "@/app/api/contacts/route";
import { GET as conversationsGET } from "@/app/api/conversations/route";
import { POST as stagePOST } from "@/app/api/pipeline/stages/route";

const state = { memberRows: [] as Record<string, unknown>[] };

function fakeDb() {
  return {
    select: () => {
      const chain: Record<string, unknown> = {};
      let table = "";
      chain.from = (source: unknown) => {
        table = getTableName(source as never);
        return chain;
      };
      chain.innerJoin = () => chain;
      chain.where = (condition: unknown) => {
        new PgDialect().sqlToQuery(condition as never);
        return chain;
      };
      chain.orderBy = () => chain;
      chain.limit = () => chain;
      (chain as { then: unknown }).then = (resolve: (value: unknown) => void) =>
        Promise.resolve(table === "member" ? state.memberRows.shift() ?? [] : []).then(resolve);
      return chain;
    },
  };
}

function loginAs(role: string) {
  mocks.requireSession.mockResolvedValue({
    userId: "user_1",
    organizationId: "org_1",
    role,
  });
  state.memberRows = Array.from({ length: 4 }, () => ({ organizationId: "org_1", role }));
}

const errOf = (body: unknown) =>
  (body as { error?: { code?: string; message?: string } }).error;

beforeEach(() => {
  vi.resetAllMocks();
  state.memberRows = [];
  mocks.getDb.mockReturnValue(fakeDb());
  mocks.ensureReadSchema.mockResolvedValue(undefined);
  mocks.getVisiblePipeline.mockResolvedValue(null);
  mocks.listConversations.mockResolvedValue([]);
  mocks.getConversation.mockResolvedValue(null);
  mocks.getContactById.mockResolvedValue(null);
  mocks.disabledChannelsFor.mockResolvedValue([]);
  loginAs("owner");
});

describe("sin sesión", () => {
  it("contactos y conversaciones responden 401", async () => {
    mocks.requireSession.mockRejectedValue(new mocks.UnauthorizedError());
    expect((await contactsGET(new Request("http://local/api/contacts"))).status).toBe(401);
    expect((await conversationsGET(new Request("http://local/api/conversations"))).status).toBe(401);
  });
});

describe("empresa cruzada", () => {
  it("un organizationId del frontend se rechaza en contactos y conversaciones", async () => {
    loginAs("owner");
    const contacts = await contactsGET(new Request("http://local/api/contacts?organizationId=org_2"));
    expect(contacts.status).toBe(403);
    expect(errOf(await contacts.json())?.code).toBe("cross_organization");

    loginAs("owner");
    const conversations = await conversationsGET(new Request("http://local/api/conversations?organizationId=org_2"));
    expect(conversations.status).toBe(403);
    expect(errOf(await conversations.json())?.code).toBe("cross_organization");
  });
});

describe("operaciones administrativas de pipeline", () => {
  it("member no puede crear etapas", async () => {
    loginAs("member");
    const response = await stagePOST(new Request("http://local/api/pipeline/stages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Nueva" }),
    }));
    expect(response.status).toBe(403);
    expect(errOf(await response.json())?.message).toBe("Solo administración puede configurar etapas.");
  });
});

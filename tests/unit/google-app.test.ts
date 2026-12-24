import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/settings/google/app/route";
import { checkGoogleApp, getInstanceGoogleApp, resolveGoogleApp } from "@/server/agenda/google-app";

/** La app de Google de la instancia: quién la cambia, cómo se valida y a quién sirve. */
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  isInstanceOwner: vi.fn(),
  business: vi.fn(),
  rows: [] as unknown[],
  written: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  requireSession: mocks.session,
}));
vi.mock("@/server/auth/on-signup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/auth/on-signup")>()),
  isInstanceOwner: mocks.isInstanceOwner,
}));
vi.mock("@/server/agenda/connectors/google-credentials", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/connectors/google-credentials")>()),
  getBusinessGoogleCredentials: mocks.business,
}));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    APP_BASE_URL: "https://crm.test",
    GOOGLE_OAUTH_BASE_URL: "https://oauth.test",
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  }),
}));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => mocks.rows }) }) }),
    insert: () => ({
      values: (value: Record<string, unknown>) => {
        mocks.written.push(value);
        return Object.assign(Promise.resolve(), { onConflictDoUpdate: async () => undefined });
      },
    }),
  }),
}));

const APP = { clientId: "123-abc.apps.googleusercontent.com", clientSecret: "secreto-de-la-app" };
const googleSays = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
const put = (body: unknown) =>
  PUT(new Request("https://crm.test/api/settings/google/app", { method: "PUT", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.stubEnv("AGENDA", "on");
  mocks.rows = [];
  mocks.written = [];
  mocks.session.mockResolvedValue({ userId: "usr_1", organizationId: "org_1", role: "owner" });
  mocks.isInstanceOwner.mockResolvedValue(true);
  mocks.business.mockResolvedValue(null);
  // Con un código inventado, Google acepta la app y rechaza solo el código.
  googleSays(400, { error: "invalid_grant" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("guardar la app", () => {
  it("la guarda cifrada y deja rastro de quién fue", async () => {
    expect((await put(APP)).status).toBe(200);
    expect(mocks.written).toHaveLength(2);
    expect(mocks.written[0]).toMatchObject({ clientId: APP.clientId, updatedBy: "usr_1" });
    expect(JSON.stringify(mocks.written)).not.toContain(APP.clientSecret);
  });

  it("el propietario de otro negocio no puede cambiarla", async () => {
    mocks.isInstanceOwner.mockResolvedValue(false);
    expect((await put(APP)).status).toBe(403);
    expect(mocks.written).toHaveLength(0);
  });

  it("no guarda lo que Google no reconoce ni lo que no parece un ID", async () => {
    googleSays(401, { error: "invalid_client" });
    expect((await put(APP)).status).toBe(422);
    expect((await put({ ...APP, clientId: "mi-correo@gmail.com" })).status).toBe(422);
    expect(mocks.written).toHaveLength(0);
  });

  it("si Google no responde, lo dice en vez de dar la app por buena", async () => {
    googleSays(503, {});
    expect(await checkGoogleApp(APP)).toMatchObject({ ok: false });
  });
});

describe("con qué app se conecta un negocio", () => {
  it("la de la instancia manda", async () => {
    await put(APP);
    mocks.rows = [mocks.written[0]];
    mocks.business.mockResolvedValue({ clientId: "propia", clientSecret: "propio" });
    expect(await getInstanceGoogleApp()).toEqual(APP);
    expect(await resolveGoogleApp("org_1")).toEqual(APP);
  });

  it("sin ella, quien ya había conectado con su propia app la sigue usando", async () => {
    mocks.business.mockResolvedValue({ clientId: "propia", clientSecret: "propio", refreshToken: "rt" });
    expect(await resolveGoogleApp("org_1")).toEqual({ clientId: "propia", clientSecret: "propio" });
  });

  it("sin ninguna no hay con qué conectar", async () => {
    expect(await resolveGoogleApp("org_1")).toBeNull();
  });
});

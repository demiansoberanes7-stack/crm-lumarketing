import { beforeEach, describe, expect, it, vi } from "vitest";

/** Un negocio suspendido no manda nada solo: ni seguimientos, ni flujos, ni reportes. */
const suspended = new Set<string>();
let rows: Record<string, unknown>[] = [];
const updates: Record<string, unknown>[] = [];
const getIntegration = vi.fn(async (): Promise<unknown> => null);
const triggerAiFollowUp = vi.fn(async () => undefined);
const enqueued = vi.fn();
const readMetadata = vi.fn(async (): Promise<unknown> => null);

function chain(result: () => unknown[]) {
  const link: Record<string, unknown> = {};
  for (const step of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit"]) link[step] = () => link;
  link.then = (resolve: (value: unknown) => void) => Promise.resolve(result()).then(resolve);
  return link;
}
let selects = 0;
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDb: () => ({
    // La primera lectura trae los pendientes; las demás, nada.
    select: () => { const first = selects++ === 0; return chain(() => (first ? rows : [])); },
    insert: () => ({ values: async (value: unknown) => { enqueued(value); } }),
    update: () => ({
      set: (value: Record<string, unknown>) => {
        updates.push(value);
        return { where: () => ({ returning: async () => rows, then: (resolve: (value: unknown) => void) => resolve([]) }) };
      },
    }),
  }),
}));
vi.mock("@/server/saas/access", () => ({ isSuspended: async (id: string) => suspended.has(id) }));
vi.mock("@/server/integrations", () => ({ getIntegration, saveIntegration: vi.fn() }));
vi.mock("@/server/temporal/activities/follow-up", () => ({ DEFAULT_FOLLOW_UP_RULE: "followup-3d", triggerAiFollowUp }));
vi.mock("@/server/organization-metadata", () => ({ readOrganizationMetadata: readMetadata, updateOrganizationMetadata: vi.fn() }));

const { runAutomationWorkerOnce } = await import("@/server/automation-queue");
const { onLeadCreated, scanInactivity } = await import("@/server/automation-events");
const { runFlowsForMessage } = await import("@/server/automation-flows/service");
const { reportsOnce } = await import("@/server/reports");

const inactivity = { rules: [{ id: "r1", enabled: true, delayHours: 1, messageText: "Hola", triggers: ["inactivity", "new_lead"] }] };

beforeEach(() => {
  suspended.clear();
  rows = [];
  updates.length = 0;
  selects = 0;
  vi.clearAllMocks();
});

describe("negocio suspendido", () => {
  it("cancela el seguimiento que tocaba y dice por qué", async () => {
    rows = [{ id: "ae_1", organizationId: "org_1", conversationId: "cv_1", ruleId: "followup-3d", triggeredBy: "manual", attempts: 1, createdAt: new Date() }];
    suspended.add("org_1");
    await runAutomationWorkerOnce();
    expect(updates.at(-1)).toMatchObject({ status: "cancelled", error: "El negocio está suspendido" });
    expect(triggerAiFollowUp).not.toHaveBeenCalled();
  });

  it("no frena los seguimientos de los demás negocios", async () => {
    rows = [{ id: "ae_2", organizationId: "org_2", conversationId: "cv_2", ruleId: "followup-3d", triggeredBy: "manual", attempts: 1, createdAt: new Date() }];
    suspended.add("org_1");
    await runAutomationWorkerOnce();
    expect(updates.at(-1)?.error).not.toBe("El negocio está suspendido");
  });

  it.each([[true, 0], [false, 1]])("suspendido=%s: un prospecto nuevo consulta sus reglas %i veces", async (stopped, times) => {
    if (stopped) suspended.add("org_1");
    await onLeadCreated({ organizationId: "org_1", contactId: "ct_1" });
    expect(getIntegration).toHaveBeenCalledTimes(times);
  });

  it.each([[true, 1], [false, 2]])("suspendido=%s: el barrido de inactividad hace %i lecturas", async (stopped, reads) => {
    rows = [{ organizationId: "org_1", credentials: inactivity, credentialsCipher: null, credentialsIv: null, credentialsTag: null }];
    if (stopped) suspended.add("org_1");
    await scanInactivity();
    expect(selects).toBe(reads);
    expect(enqueued).not.toHaveBeenCalled();
  });

  it.each([[true, 0], [false, 1]])("suspendido=%s: un mensaje con palabra clave busca flujos %i veces", async (stopped, times) => {
    if (stopped) suspended.add("org_1");
    await expect(runFlowsForMessage({ organizationId: "org_1", contactId: "ct_1", text: "hola" })).resolves.toEqual({ executed: 0, steps: [] });
    expect(getIntegration).toHaveBeenCalledTimes(times);
  });

  it.each([[true, 1], [false, 2]])("suspendido=%s: el reporte por correo lee sus datos %i veces", async (stopped, reads) => {
    readMetadata.mockResolvedValue({ scheduledReport: { active: true, frequency: "semanal", hour: 8, accountId: "acc_1", recipients: ["a@b.mx"] } });
    rows = [{ id: "org_1" }];
    if (stopped) suspended.add("org_1");
    // Sin suspender pasa a revisar si ya toca enviarlo; suspendido se queda en la configuración.
    await reportsOnce();
    if (stopped) expect(readMetadata).toHaveBeenCalledTimes(reads);
    else expect(readMetadata.mock.calls.length).toBeGreaterThanOrEqual(reads);
  });
});

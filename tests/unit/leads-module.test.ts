import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BusinessContext } from "@/lib/tenant/context";

const mocks = vi.hoisted(() => ({
  moveLeadToStage: vi.fn(async () => ({ ok: true, lead: { id: "lead_1" }, changed: true })),
  listPipelineStages: vi.fn(async () => []),
  firstPipelineStage: vi.fn(async () => null),
}));

vi.mock("@/server/leads/stage-history", () => ({
  moveLeadToStage: mocks.moveLeadToStage,
}));
vi.mock("@/server/leads/pipeline", () => ({
  listPipelineStages: mocks.listPipelineStages,
  firstPipelineStage: mocks.firstPipelineStage,
}));

import {
  firstOpeningTemplate,
  isOpeningStage,
  isTerminalStage,
  stageTemplatesFor,
  transitionLeadStage,
  validateStageTransition,
} from "@/modules/leads/public";

const ctx = (can = true): BusinessContext => ({
  organizationId: "org_1",
  userId: "user_1",
  role: "owner",
  membership: { organizationId: "org_1", role: "owner" },
  can: () => can,
});

const request = {
  leadId: "lead_1",
  toStageId: "stage_lost",
  source: "dueno" as const,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.moveLeadToStage.mockResolvedValue({ ok: true, lead: { id: "lead_1" }, changed: true });
});

describe("módulo leads — definiciones y transiciones", () => {
  it("siembra las etapas del pipeline sin tocar las existentes", () => {
    expect(stageTemplatesFor("prospectos").map((s) => s.name)).toContain("Cierre ganado");
    expect(stageTemplatesFor("clientes").map((s) => s.name)).toContain("Nuevo cliente");
    expect(firstOpeningTemplate("prospectos")?.kind).toBe("open");
    expect(isOpeningStage("qualified")).toBe(true);
    expect(isTerminalStage("lost")).toBe(true);
  });

  it("exige motivo al entrar a perdido, pero no al reordenar", () => {
    expect(validateStageTransition({ changed: true, toKind: "lost" })).toEqual({
      ok: false,
      reason: "loss_reason_required",
    });
    expect(validateStageTransition({
      changed: true,
      toKind: "lost",
      lossReason: "precio",
    })).toEqual({ ok: true });
    expect(validateStageTransition({ changed: false, toKind: "lost" })).toEqual({ ok: true });
  });
});

describe("servicios de aplicación de leads", () => {
  it("conserva el contexto empresarial al delegar la transición", async () => {
    const result = await transitionLeadStage({ ...request, ctx: ctx() });
    expect(result.ok).toBe(true);
    expect(mocks.moveLeadToStage).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: "org_1",
      leadId: "lead_1",
      toStageId: "stage_lost",
      actorUserId: "user_1",
    }));
  });

  it("rechaza la transición sin permiso antes de escribir", async () => {
    const result = await transitionLeadStage({ ...request, ctx: ctx(false), toKind: "open" });
    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.moveLeadToStage).not.toHaveBeenCalled();
  });

  it("valida la regla de negocio antes de llamar a la puerta única", async () => {
    const result = await transitionLeadStage({ ...request, ctx: ctx(), toKind: "lost" });
    expect(result).toEqual({ ok: false, reason: "loss_reason_required" });
    expect(mocks.moveLeadToStage).not.toHaveBeenCalled();
  });
});

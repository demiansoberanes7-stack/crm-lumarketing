import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

vi.mock("@/modules/contacts/public", () => ({
  updateContact: vi.fn(async () => ({ ok: true, contact: {} })),
  addContactNote: vi.fn(async () => ({ ok: true, noteId: "ctn_1" })),
  moveContactToStage: vi.fn(async () => ({ ok: true })),
}));

import {
  AUTOMATION_ACTIONS,
  AUTOMATION_ACTION_TYPES,
  automationContext,
  runAutomationAction,
} from "@/server/automation-actions";
import { updateContact, moveContactToStage } from "@/modules/contacts/public";

const read = (...parts: string[]) =>
  readFileSync(path.join(process.cwd(), ...parts), "utf8");

const ownerCtx = automationContext({
  organizationId: "org_1",
  actorUserId: "user_1",
  actorRole: "owner",
});

describe("Prompt 39 — registro de acciones tipadas", () => {
  it("registra exactamente las cuatro acciones permitidas con permiso de escritura", () => {
    expect(AUTOMATION_ACTION_TYPES).toEqual(["set_status", "assign_owner", "add_note", "move_stage"]);
    for (const type of AUTOMATION_ACTION_TYPES) {
      expect(AUTOMATION_ACTIONS[type].permission).toBe("contacts:write");
      expect(AUTOMATION_ACTIONS[type].schema).toBeDefined();
    }
  });

  it("rechaza parámetros inválidos antes de invocar cualquier servicio", async () => {
    const result = await runAutomationAction({
      type: "set_status",
      ctx: ownerCtx,
      contactId: "ct_1",
      params: { customerStatus: "no_existe" },
    });
    expect(result.ok).toBe(false);
    expect(updateContact).not.toHaveBeenCalled();
  });

  it("rechaza una acción cuando el rol no tiene permiso", async () => {
    const memberCtx = automationContext({
      organizationId: "org_1",
      actorUserId: "user_2",
      actorRole: "member",
    });
    const result = await runAutomationAction({
      type: "add_note",
      ctx: memberCtx,
      contactId: "ct_1",
      params: { text: "Nota" },
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Permiso no concedido");
  });

  it("falla cerrado cuando falta el actor y no eleva el rol por defecto", async () => {
    const ctx = automationContext({ organizationId: "org_1" });
    expect(ctx.role).toBe("member");
    const result = await runAutomationAction({
      type: "add_note",
      ctx,
      contactId: "ct_1",
      params: { text: "Nota" },
    });
    expect(result).toMatchObject({ ok: false });
    expect(result.message).toContain("actor autorizado");
  });

  it("ejecuta set_status y assign_owner mediante casos de uso de dominio", async () => {
    expect((await runAutomationAction({
      type: "set_status",
      ctx: ownerCtx,
      contactId: "ct_1",
      params: { customerStatus: "cerrado" },
    })).ok).toBe(true);
    expect(updateContact).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      contactId: "ct_1",
      customerStatus: "cerrado",
    }));

    expect((await runAutomationAction({
      type: "assign_owner",
      ctx: ownerCtx,
      contactId: "ct_1",
      params: { assignedUserId: "mem_1" },
    })).ok).toBe(true);
    expect(updateContact).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      assignedUserId: "mem_1",
    }));
  });

  it("mueve etapa resolviendo el lead por casos de uso, sin SQL en la acción", async () => {
    expect((await runAutomationAction({
      type: "move_stage",
      ctx: ownerCtx,
      contactId: "ct_1",
      params: { stageId: "stg_1" },
    })).ok).toBe(true);
    expect(moveContactToStage).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: "org_1" }),
      "ct_1",
      "prospectos",
      "stg_1"
    );
  });

  it("el registro no contiene SQL ni evaluación de código", () => {
    const source = read("src", "server", "automation-actions.ts");
    expect(source).not.toMatch(/\bSELECT\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b/i);
    expect(source).not.toContain("eval(");
    expect(source).not.toContain("new Function(");
    expect(source).not.toContain("sql`");
  });
});

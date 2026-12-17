import { describe, expect, it } from "vitest";
import {
  canImport,
  defineModule,
  publicEntrypoint,
  validateModuleGraph,
  type ModuleGraph,
} from "@/modules/shared";
import { contactsModule } from "@/modules/contacts/public";

const graphOf = (modules: ReturnType<typeof defineModule>[]): ModuleGraph => {
  const result = validateModuleGraph(modules);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.graph;
};

describe("manifiestos de módulos", () => {
  it("normaliza y congela dependencias y recursos propios", () => {
    const auditModule = defineModule({
      id: "audit",
      dependsOn: ["contacts", "contacts"],
      owns: ["business_audit_log", "business_audit_log"],
    });
    expect(auditModule).toEqual({
      id: "audit",
      dependsOn: ["contacts"],
      owns: ["business_audit_log"],
    });
    expect(Object.isFrozen(auditModule)).toBe(true);
  });

  it("rechaza ids inválidos y autodependencia al definir", () => {
    expect(() => defineModule({ id: "Audit_Log" })).toThrow(/Id de módulo inválido/);
    expect(() => defineModule({ id: "audit", dependsOn: ["audit"] })).toThrow(/sí mismo/);
  });

  it("valida un grafo acíclico con dependencias existentes", () => {
    const result = validateModuleGraph([
      defineModule({ id: "shared" }),
      defineModule({ id: "contacts" }),
      defineModule({ id: "sales", dependsOn: ["contacts"] }),
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(Object.keys(result.graph)).toEqual(["shared", "contacts", "sales"]);
  });

  it("detecta duplicados, dependencias desconocidas y ciclos", () => {
    const duplicate = validateModuleGraph([
      defineModule({ id: "contacts" }),
      defineModule({ id: "contacts" }),
    ]);
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.errors.join(" ")).toMatch(/duplicado/);

    const unknown = validateModuleGraph([
      defineModule({ id: "sales", dependsOn: ["contacts"] }),
    ]);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.errors.join(" ")).toMatch(/que no existe/);

    const cycle = validateModuleGraph([
      defineModule({ id: "a", dependsOn: ["b"] }),
      defineModule({ id: "b", dependsOn: ["a"] }),
    ]);
    expect(cycle.ok).toBe(false);
    if (!cycle.ok) expect(cycle.errors.join(" ")).toMatch(/circular/);
  });
});

describe("reglas de importación entre capas y módulos", () => {
  const graph = graphOf([
    defineModule({ id: "shared" }),
    defineModule({ id: "contacts" }),
    defineModule({ id: "sales", dependsOn: ["contacts"] }),
  ]);
  const request = (over: Partial<Parameters<typeof canImport>[0]>) =>
    canImport({
      graph,
      fromModule: "sales",
      fromLayer: "application",
      toModule: "contacts",
      toLayer: "public",
      ...over,
    });

  it("respeta la dirección de capas dentro del mismo módulo", () => {
    expect(request({ fromModule: "sales", toModule: "sales", fromLayer: "application", toLayer: "domain" })).toEqual({ allowed: true });
    expect(request({ fromModule: "sales", toModule: "sales", fromLayer: "domain", toLayer: "application" })).toMatchObject({ allowed: false });
    expect(request({ fromModule: "sales", toModule: "sales", fromLayer: "presentation", toLayer: "infrastructure" })).toMatchObject({ allowed: false });
  });

  it("solo permite el public del módulo declarado como dependencia", () => {
    expect(request({})).toEqual({ allowed: true });
    expect(request({ toLayer: "domain" })).toMatchObject({ allowed: false, reason: expect.stringMatching(/Import profundo/) });
    expect(request({ toModule: "shared", toLayer: "domain" })).toMatchObject({ allowed: false });
    expect(request({ toModule: "shared", toLayer: "public" })).toEqual({ allowed: true });
    expect(request({ fromModule: "contacts", toModule: "sales" })).toMatchObject({ allowed: false, reason: expect.stringMatching(/no declara dependencia/) });
  });

  it("domain nunca importa otro módulo", () => {
    expect(request({ fromLayer: "domain" })).toMatchObject({ allowed: false, reason: expect.stringMatching(/domain no puede/) });
  });

  it("rechaza un módulo origen desconocido", () => {
    expect(request({ fromModule: "fantasma" })).toMatchObject({ allowed: false });
  });

  it("expone la ruta canónica del public", () => {
    expect(publicEntrypoint("contacts")).toBe("src/modules/contacts/public.ts");
  });
});

describe("fronteras del módulo contacts real", () => {
  const realGraph = graphOf([defineModule({ id: "shared" }), contactsModule]);

  it("usa el manifiesto real: recursos propios y dependsOn vacío", () => {
    expect(contactsModule.id).toBe("contacts");
    expect(contactsModule.dependsOn).toEqual([]);
    expect(contactsModule.owns).toContain("contact");
    expect(contactsModule.owns).toContain("contact_note");
    expect(contactsModule.owns).toContain("contact_assignment_history");
  });

  it("canImport aplica las fronteras de capa con el manifiesto real", () => {
    expect(canImport({
      graph: realGraph,
      fromModule: "contacts",
      fromLayer: "presentation",
      toModule: "contacts",
      toLayer: "application",
    })).toEqual({ allowed: true });
    expect(canImport({
      graph: realGraph,
      fromModule: "contacts",
      fromLayer: "presentation",
      toModule: "contacts",
      toLayer: "infrastructure",
    })).toMatchObject({ allowed: false });
    expect(canImport({
      graph: realGraph,
      fromModule: "contacts",
      fromLayer: "domain",
      toModule: "contacts",
      toLayer: "application",
    })).toMatchObject({ allowed: false });

    // Un consumidor externo solo puede entrar por `public` y si lo declara.
    const consumerGraph = graphOf([
      defineModule({ id: "shared" }),
      contactsModule,
      defineModule({ id: "consumer", dependsOn: ["contacts"] }),
    ]);
    expect(canImport({
      graph: consumerGraph,
      fromModule: "consumer",
      fromLayer: "application",
      toModule: "contacts",
      toLayer: "public",
    })).toEqual({ allowed: true });
    expect(canImport({
      graph: consumerGraph,
      fromModule: "consumer",
      fromLayer: "application",
      toModule: "contacts",
      toLayer: "domain",
    })).toMatchObject({ allowed: false, reason: expect.stringMatching(/Import profundo/) });
  });
});

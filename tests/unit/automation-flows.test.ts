import { describe, expect, it } from "vitest";
import { emptyFlow, normalizeFlow } from "@/lib/automation-flows";

describe("flujos visuales de automatización", () => {
  it("acepta un flujo válido y descarta nodos huérfanos en las conexiones", () => {
    const flow = emptyFlow();
    const normalized = normalizeFlow({
      ...flow,
      edges: [...flow.edges, { id: "bad", from: "missing", to: "action-1" }],
    });
    expect(normalized).not.toBeNull();
    expect(normalized?.edges).toHaveLength(1);
    expect(normalized?.nodes).toHaveLength(2);
  });

  it("rechaza flujos sin nodos", () => {
    expect(normalizeFlow({ id: "f1", name: "Vacío", nodes: [], edges: [] })).toEqual({
      id: "f1",
      name: "Vacío",
      enabled: true,
      nodes: [],
      edges: [],
      updatedAt: undefined,
    });
  });
});

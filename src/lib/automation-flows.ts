export const FLOW_NODE_TYPES = ["trigger", "condition", "action"] as const;
export type FlowNodeType = (typeof FLOW_NODE_TYPES)[number];

export const FLOW_TRIGGERS = ["message_keyword", "new_lead", "contact_created", "stage_change"] as const;
export type FlowTrigger = (typeof FLOW_TRIGGERS)[number];

export const FLOW_CONDITIONS = ["keyword", "status", "stage"] as const;
export type FlowCondition = (typeof FLOW_CONDITIONS)[number];

export const FLOW_ACTIONS = ["send_product", "reply", "set_status", "assign_owner", "add_note", "move_stage", "send_email"] as const;
export type FlowAction = (typeof FLOW_ACTIONS)[number];

export type FlowNodeConfig = {
  keywords?: string[];
  text?: string;
  productId?: string;
  status?: "activo" | "pausado" | "cerrado" | "perdido" | null;
  assignedUserId?: string | null;
  stageId?: string;
  delayMinutes?: number;
  emailAccountId?: string;
  teamMemberIds?: string[];
  manualEmails?: string[];
  includeContactEmail?: boolean;
  subject?: string;
  body?: string;
};

export type FlowNode = {
  id: string;
  type: FlowNodeType;
  subtype: FlowTrigger | FlowCondition | FlowAction;
  label: string;
  x: number;
  y: number;
  config?: FlowNodeConfig;
};

export type FlowEdge = { id: string; from: string; to: string; sourceHandle?: "yes" | "no" };

export type AutomationFlow = {
  id: string;
  name: string;
  enabled: boolean;
  nodes: FlowNode[];
  edges: FlowEdge[];
  updatedAt?: string;
};

export function emptyFlow(): AutomationFlow {
  return {
    id: `flow_${Date.now().toString(36)}`,
    name: "Nuevo flujo",
    enabled: true,
    nodes: [
      { id: "trigger-1", type: "trigger", subtype: "message_keyword", label: "Mensaje con palabras clave", x: 80, y: 200, config: { keywords: ["hola", "información"] } },
      { id: "action-1", type: "action", subtype: "send_product", label: "Enviar ficha", x: 420, y: 200, config: {} },
    ],
    edges: [{ id: "edge-1", from: "trigger-1", to: "action-1" }],
  };
}

export function normalizeFlow(value: unknown): AutomationFlow | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<AutomationFlow>;
  if (typeof raw.id !== "string" || typeof raw.name !== "string") return null;
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) return null;
  const nodes = raw.nodes.filter((node): node is FlowNode =>
    Boolean(node && typeof node.id === "string" && FLOW_NODE_TYPES.includes(node.type))
  );
  const ids = new Set(nodes.map((node) => node.id));
  const edges = raw.edges.filter((edge): edge is FlowEdge =>
    Boolean(edge && typeof edge.from === "string" && typeof edge.to === "string" && ids.has(edge.from) && ids.has(edge.to))
  );
  return {
    id: raw.id,
    name: raw.name.slice(0, 120),
    enabled: raw.enabled !== false,
    nodes,
    edges,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

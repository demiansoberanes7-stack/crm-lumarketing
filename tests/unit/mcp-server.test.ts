import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withMcpPrincipal } from "@/server/mcp/context";
import { CRM_TOOLS } from "@/server/mcp/crm-tools";
import type { McpPrincipal } from "@/server/mcp/oauth";
import { createMcpServer, requiredScope } from "@/server/mcp/server";

/**
 * Verifica qué herramientas anuncia el servidor MCP por tier, sin tocar la
 * base de datos: tools/list y health_check no requieren datos.
 */

const savedEnv = { ...process.env };

beforeEach(() => {
  process.env.MCP_AUTH_BASE_URL = "https://crm.example.com";
  delete process.env.APP_BASE_URL;
  delete process.env.MCP_WRITE_ENABLED;
  delete process.env.MCP_DELETE_ENABLED;
  delete process.env.MCP_SEND_ENABLED;
  delete process.env.MCP_ADMIN_ENABLED;
});

afterEach(() => {
  process.env = { ...savedEnv };
});

const READ_TOOLS = [
  "health_check",
  "get_profile",
  "list_contacts",
  "get_contact",
  "get_pipeline",
  "list_quotes",
  "list_catalog",
  "get_commercial_metrics",
  "actions_list",
  "actions_describe",
  "actions_run",
];

async function withServer(run: (client: Client) => Promise<void>): Promise<void> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    await run(client);
  } finally {
    await client.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

async function toolNames(): Promise<string[]> {
  let names: string[] = [];
  await withServer(async (client) => {
    const result = await client.listTools();
    names = result.tools.map((tool) => tool.name);
  });
  return names;
}

describe("herramientas anunciadas por tier", () => {
  it("siempre anuncia lectura y las meta-herramientas", async () => {
    const names = await toolNames();
    for (const name of READ_TOOLS) expect(names).toContain(name);
    expect(names).not.toContain("create_contact");
    expect(names).not.toContain("delete_contact");
    expect(names).not.toContain("update_contact");
  });

  it("anuncia las de escritura con MCP_WRITE_ENABLED=true", async () => {
    process.env.MCP_WRITE_ENABLED = "true";
    const names = await toolNames();
    expect(names).toContain("create_contact");
    expect(names).toContain("update_contact");
    expect(names).toContain("create_quote");
    expect(names).toContain("move_lead");
    expect(names).toContain("set_quote_status");
    expect(names).not.toContain("delete_contact");
  });

  it("anuncia delete_contact solo con MCP_DELETE_ENABLED=true", async () => {
    process.env.MCP_DELETE_ENABLED = "true";
    const names = await toolNames();
    expect(names).toContain("delete_contact");
    expect(names).not.toContain("update_contact");
  });

  it("anuncia las de envío solo con MCP_SEND_ENABLED=true", async () => {
    let names = await toolNames();
    expect(names).not.toContain("send_message");
    expect(names).not.toContain("send_quote");
    expect(names).not.toContain("send_email");

    process.env.MCP_SEND_ENABLED = "true";
    names = await toolNames();
    expect(names).toContain("send_message");
    expect(names).toContain("send_quote");
    expect(names).toContain("send_email");
  });

  it("anuncia list_audit solo con MCP_ADMIN_ENABLED=true", async () => {
    let names = await toolNames();
    expect(names).not.toContain("list_audit");

    process.env.MCP_ADMIN_ENABLED = "true";
    names = await toolNames();
    expect(names).toContain("list_audit");
  });
});

describe("health_check", () => {
  it("responde sin autenticación ni base de datos", async () => {
    await withServer(async (client) => {
      const result = await client.callTool({ name: "health_check", arguments: {} });
      expect(result.isError).toBeUndefined();
      expect(result.structuredContent).toEqual({ status: "ok", readOnly: true });
    });
  });
});

describe("meta-herramientas sin token", () => {
  it("actions_list exige autenticación", async () => {
    await withServer(async (client) => {
      const result = await client.callTool({ name: "actions_list", arguments: {} });
      expect(result.isError).toBe(true);
      const content = result.content as Array<{ type: string; text: string }>;
      expect(content[0]?.text).toMatch(/Authentication required/);
    });
  });
});

describe("herramientas crm_* para cualquier asistente", () => {
  const principal = (...scopes: string[]): McpPrincipal => ({
    userId: "u", organizationId: "o", role: "owner", clientId: "c", tokenId: "t", scopes: new Set(scopes),
  });
  const listFor = (who: McpPrincipal) => withMcpPrincipal(who, async () => {
    let tools: Awaited<ReturnType<Client["listTools"]>>["tools"] = [];
    await withServer(async (client) => { tools = (await client.listTools()).tools; });
    return tools;
  });
  const reader = ["crm:read", "crm.quotes.read", "crm.catalog.read", "crm.metrics.read"];

  it("con solo lectura no se anuncia nada que cambie o envíe", async () => {
    process.env.MCP_WRITE_ENABLED = "true";
    process.env.MCP_SEND_ENABLED = "true";
    const tools = await listFor(principal(...reader));
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "crm_get_contact", "crm_get_conversation", "crm_get_current_user", "crm_list_conversations", "crm_list_deals", "crm_list_members",
      "crm_list_messages", "crm_list_tasks", "crm_search_contacts", "get_commercial_metrics", "health_check", "list_catalog", "list_quotes",
    ]);
    expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
  });

  it("escribir y enviar necesitan su permiso y su bandera", async () => {
    const all = principal(...reader, "crm:write", "crm:send");
    expect((await listFor(all)).some((tool) => ["crm_create_contact", "crm_send_message"].includes(tool.name))).toBe(false);
    process.env.MCP_WRITE_ENABLED = "true";
    process.env.MCP_SEND_ENABLED = "true";
    const names = (await listFor(all)).map((tool) => tool.name);
    for (const tool of CRM_TOOLS) expect(names).toContain(tool.name);
    expect((await listFor(principal(...reader, "crm:write"))).some((tool) => tool.name === "crm_send_message")).toBe(false);
  });

  it("ninguna borra ni manda a varios, y enviar avisa que es real", () => {
    expect(CRM_TOOLS.some((tool) => /delete|remove|broadcast|sql|query|http/.test(tool.name))).toBe(false);
    for (const tool of CRM_TOOLS.filter((item) => item.name.startsWith("crm_send_"))) {
      expect(tool.description).toMatch(/MENSAJE REAL/);
      expect(tool.destructive).toBe(true);
      expect(tool.input.safeParse({ conversation_id: "cv_1", text: "hola", template_name: "x", language: "es" }).success).toBe(false);
      expect(Object.keys(tool.input.shape)).toContain("idempotency_key");
      expect(Object.keys(tool.input.shape).some((key) => /ids$|recipients|contacts/.test(key))).toBe(false);
    }
  });

  it("los argumentos se validan: tipos, topes y campos que no existen", () => {
    const input = (name: string) => CRM_TOOLS.find((tool) => tool.name === name)!.input;
    expect(input("crm_list_conversations").parse({})).toEqual({ limit: 20 });
    expect(input("crm_list_conversations").safeParse({ limit: 51 }).success).toBe(false);
    expect(input("crm_list_conversations").safeParse({ channel: "fax" }).success).toBe(false);
    expect(input("crm_list_conversations").safeParse({ updated_after: "ayer" }).success).toBe(false);
    expect(input("crm_list_messages").safeParse({ conversation_id: "cv_1", limit: 101 }).success).toBe(false);
    expect(input("crm_update_contact").safeParse({ contact_id: "ct_1", organization_id: "otro" }).success).toBe(false);
    expect(input("crm_create_contact").safeParse({ name: "Ana", email: "no-es-correo" }).success).toBe(false);
  });

  it("dice qué permiso falta, solo de lo que está encendido", () => {
    expect(requiredScope("crm_list_messages")).toBe("crm:read");
    expect(requiredScope("crm_send_message")).toBeNull();
    process.env.MCP_SEND_ENABLED = "true";
    expect(requiredScope("crm_send_message")).toBe("crm:send");
    expect(requiredScope("inventada")).toBeNull();
  });
});

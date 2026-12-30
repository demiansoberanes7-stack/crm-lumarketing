import { z } from "zod";
import {
  actionKindEnabled,
  type McpActionKind,
  type McpPrincipal,
} from "@/server/mcp/oauth";

/**
 * Registro de acciones del CRM expuestas por MCP.
 *
 * En vez de una herramienta por operación (600+), cada acción declara su
 * dominio, tier, scope y handler; las meta-herramientas `actions_list`,
 * `actions_describe` y `actions_run` las descubren y ejecutan. Así el LLM ve
 * pocas herramientas nativas pero puede operar todo el sistema.
 */

export type McpActionResult = {
  text: string;
  structuredContent?: Record<string, unknown>;
};

export type McpActionDefinition = {
  name: string;
  domain: string;
  kind: McpActionKind;
  scope: string;
  title: string;
  description: string;
  destructive?: boolean;
  inputSchema: z.ZodTypeAny;
  /** Parsea la entrada y ejecuta el handler del servicio. */
  execute: (principal: McpPrincipal, rawInput: unknown) => Promise<McpActionResult>;
};

export function defineAction<TInput>(def: {
  name: string;
  domain: string;
  kind: McpActionKind;
  scope: string;
  title: string;
  description: string;
  destructive?: boolean;
  input: z.ZodType<TInput>;
  handler: (principal: McpPrincipal, input: TInput) => Promise<McpActionResult>;
}): McpActionDefinition {
  return {
    name: def.name,
    domain: def.domain,
    kind: def.kind,
    scope: def.scope,
    title: def.title,
    description: def.description,
    ...(def.destructive !== undefined ? { destructive: def.destructive } : {}),
    inputSchema: def.input,
    // async para que una entrada inválida llegue como rechazo (no como throw
    // síncrono) y el llamador la audite siempre por el mismo camino.
    execute: async (principal, rawInput) =>
      def.handler(principal, def.input.parse(rawInput)),
  };
}

const registry = new Map<string, McpActionDefinition>();

/**
 * Alta de acciones (upsert): se llama al arrancar y vuelve segura ante una
 * re-evaluación de módulos en desarrollo.
 */
export function registerActions(actions: McpActionDefinition[]): void {
  for (const action of actions) registry.set(action.name, action);
}

export function getAllActions(): McpActionDefinition[] {
  return [...registry.values()];
}

export function findAction(name: string): McpActionDefinition | undefined {
  return registry.get(name);
}

/**
 * Acciones visibles para el principal del token: tier habilitado + scope
 * concedido. Es lo que responde `actions_list` y lo que acepta `actions_run`.
 */
export function availableActions(principal: McpPrincipal): McpActionDefinition[] {
  return getAllActions().filter(
    (action) => actionKindEnabled(action.kind) && principal.scopes.has(action.scope)
  );
}

export function isActionAvailable(
  principal: McpPrincipal,
  action: McpActionDefinition
): boolean {
  return actionKindEnabled(action.kind) && principal.scopes.has(action.scope);
}

type JsonSchema = Record<string, unknown>;

/** Esquema que `actions_describe` le da al asistente para saber qué pedir. */
export function zodToInputSchema(schema: z.ZodTypeAny): JsonSchema {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
  return rest;
}

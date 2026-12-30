import { ZodError } from "zod";
import { MetaApiError } from "@/lib/meta/client";
import { SendError } from "@/server/inbox/send";
import { ProjectError } from "@/server/projects/errors";

/** Problema que el asistente puede entender y resolver. */
export class McpToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpToolError";
  }
}

/**
 * Texto seguro para el asistente. Los servicios lanzan `Error` a secas con un
 * mensaje escrito para personas; cualquier otra cosa (base de datos, red, un
 * fallo del código) puede traer SQL, rutas o datos: se anota aquí y afuera sale
 * un aviso general.
 */
export function publicErrorMessage(error: unknown): string {
  if (error instanceof ZodError) {
    return `Entrada inválida: ${error.issues.map((issue) => `${issue.path.join(".") || "entrada"}: ${issue.message}`).join("; ")}`;
  }
  if (error instanceof McpToolError || error instanceof SendError || error instanceof ProjectError || error instanceof MetaApiError) return error.message;
  if (error instanceof Error && error.constructor === Error && !("code" in error) && error.cause === undefined && error.message.length <= 500) {
    return error.message;
  }
  console.error("[mcp] la herramienta falló:", error);
  return "No se pudo completar la operación en el CRM. Inténtalo más tarde.";
}

import { z } from "zod";
import { apiError, withAuth } from "@/lib/api";
import { runInicioCommand, type InicioMode } from "@/server/inicio/commands";

export const dynamic = "force-dynamic";

const schema = z.object({
  mode: z.enum(["preguntar", "crear", "analizar", "actuar"]),
  message: z.string().trim().min(1).max(2000),
});

export const POST = withAuth(async (session, req: Request) => {
  const body = await schema.safeParseAsync(await req.json().catch(() => null));
  if (!body.success) return apiError(422, "invalid_body", "Consulta inválida");
  const result = await runInicioCommand(
    session.organizationId,
    session.userId,
    body.data.mode as InicioMode,
    body.data.message
  );
  return Response.json(result);
});

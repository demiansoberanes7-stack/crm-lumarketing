import { servePublicFile } from "@/server/files/serve";

export const dynamic = "force-dynamic";

/**
 * Media pública con cualquier profundidad: `/api/media/public/[orgId]/catalog/[archivo]`.
 *
 * Qué se sirve y qué no lo decide `servePublicFile()` en
 * `src/server/files/serve.ts`, que es la única implementación de esta superficie.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ orgId: string; path: string[] }> }
) {
  const { orgId, path } = await params;
  return servePublicFile(req, orgId, path);
}

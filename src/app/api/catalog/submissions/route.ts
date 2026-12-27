import { withAdmin } from "@/lib/api";
import { listSubmissions } from "@/server/catalog/submissions";

export const dynamic = "force-dynamic";

/** Propiedades que mandó el público. Trae datos de contacto: solo administración. */
export const GET = withAdmin(async (session) => Response.json(await listSubmissions(session.organizationId)));

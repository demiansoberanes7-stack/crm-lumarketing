import { socialRoute } from "@/server/social/http";
import { listSocialProducts } from "@/server/social/service";

export const dynamic = "force-dynamic";

/** Lo que hoy se ofrece, para elegir de qué trata la publicación. */
export const GET = socialRoute(async (session, _req: Request) => ({ products: await listSocialProducts(session) }));

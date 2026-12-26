import { z } from "zod";
import { parseBody, withAdmin, withAuth } from "@/lib/api";
import { supplierCategoriesSchema } from "@/lib/supplier-categories";
import { getSupplierCategories, saveSupplierCategories } from "@/server/supplier-categories";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => Response.json({ categories: await getSupplierCategories(session.organizationId) }));

export const PUT = withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, z.object({ categories: supplierCategoriesSchema }));
  if (!body.ok) return body.response;
  await saveSupplierCategories(session.organizationId, body.data.categories);
  return Response.json({ categories: body.data.categories });
});

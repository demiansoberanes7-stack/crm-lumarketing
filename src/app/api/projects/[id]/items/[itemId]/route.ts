import { withOwnRecord } from "@/server/auth/advisor-scope";
import { parseBody } from "@/lib/api";
import { updateItemSchema } from "@/lib/project-contract";
import { deleteItem, updateItem } from "@/server/projects/items";
import { projectErrorResponse } from "@/server/projects/errors";

export const PATCH = withOwnRecord("project", "Proyecto no encontrado", async (session, req: Request, { params }: { params: Promise<{ id: string; itemId: string }> }) => {
  const { id, itemId } = await params;
  const body = await parseBody(req, updateItemSchema);
  if (!body.ok) return body.response;
  try {
    return Response.json({
      item: await updateItem(session.organizationId, id, itemId, body.data),
    });
  } catch (error) {
    return projectErrorResponse(error);
  }
});

export const DELETE = withOwnRecord("project", "Proyecto no encontrado", async (session, _req, { params }: { params: Promise<{ id: string; itemId: string }> }) => {
  const { id, itemId } = await params;
  try {
    await deleteItem(session.organizationId, id, itemId);
    return Response.json({ ok: true });
  } catch (error) {
    return projectErrorResponse(error);
  }
});
